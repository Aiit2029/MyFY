"""Strict, bounded HTTPS image acquisition; no application state or persistence.

Resolve once, reject the *entire* answer if any address is unsafe, and dial one
numeric address directly.  There is no retry, proxy, redirect, or second lookup.
A saturated resolver fails closed: at most two DNS workers may remain blocked in
OS resolution, even when callers have already hit their DNS deadline.
"""

from __future__ import annotations

import hashlib
import http.client
import io
import ipaddress
import math
import queue
import re
import socket
import ssl
import threading
import time
import warnings
from concurrent.futures import Future
from urllib.parse import urlsplit

from PIL import Image

MAX_URL_LENGTH = 2048
MAX_BYTES = 2 * 1024 * 1024
MAX_DIMENSION = 4096
MAX_PIXELS = 16_000_000
TOTAL_TIMEOUT = 30.0
DNS_TIMEOUT = 5.0
CONNECT_TIMEOUT = 5.0
READ_TIMEOUT = 5.0
DNS_WORKERS = 2
MAX_HEADER_BYTES = 32 * 1024
MAX_WIRE_BYTES = MAX_BYTES + 128 * 1024
_CHUNK_SIZE = 64 * 1024
_FORMATS = {"image/jpeg": ("JPEG", "jpg"), "image/png": ("PNG", "png"), "image/webp": ("WEBP", "webp")}
_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\Z")
_BAD_ESCAPE = re.compile(r"%(?![0-9a-fA-F]{2})|%(?:0[0-9a-f]|1[0-9a-f]|20|5c|7f)", re.IGNORECASE)
# DNS special-use names are not public image origins even if an allowlist is wrong.
_SPECIAL_SUFFIXES = (
    "localhost", "local", "localdomain", "internal", "intranet", "lan", "home", "corp",
    "invalid", "test", "example", "onion", "alt", "arpa", "example.com", "example.net", "example.org",
)
# Reject special-use, translation and transition allocations even when the
# Python version's is_global registry treats individual exceptions as global.
_SPECIAL_V4 = tuple(ipaddress.ip_network(value) for value in (
    "192.0.0.0/24", "192.31.196.0/24", "192.52.193.0/24", "192.88.99.0/24", "192.175.48.0/24",
))
_SPECIAL_V6 = tuple(ipaddress.ip_network(value) for value in (
    "64:ff9b::/96", "64:ff9b:1::/48", "2001::/23", "2002::/16", "2620:4f:8000::/48", "3fff::/20",
))


class SafeImageError(ValueError):
    """Stable, intentionally URL- and exception-detail-free acquisition error."""


def _remaining(deadline: float, cap: float) -> float:
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise SafeImageError("Image download deadline exceeded")
    return min(cap, remaining)


def _parse_url(url: str, allowed_hosts: tuple[str, ...]) -> tuple[str, str]:
    if (
        not isinstance(url, str) or not url or len(url) > MAX_URL_LENGTH
        or not url.isascii() or any(ord(c) <= 32 or ord(c) == 127 for c in url)
        or "\\" in url or "#" in url or _BAD_ESCAPE.search(url)
    ):
        raise SafeImageError("Invalid image URL")
    try:
        parsed = urlsplit(url)
        host = parsed.hostname
        port = parsed.port
    except ValueError:
        raise SafeImageError("Invalid image URL") from None
    if (
        not url.startswith("https://") or parsed.scheme != "https" or not host
        or parsed.username is not None or parsed.password is not None
        or port not in (None, 443) or parsed.netloc not in (host, host + ":443")
        or len(host) > 253 or host != host.lower() or "." not in host
        or not re.fullmatch(r"[a-z]{2,63}", host.rsplit(".", 1)[-1])
        or not all(_LABEL.fullmatch(label) for label in host.split("."))
        or any(label.startswith("xn--") for label in host.split("."))
        or any(host == suffix or host.endswith("." + suffix) for suffix in _SPECIAL_SUFFIXES)
    ):
        raise SafeImageError("Invalid image URL")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise SafeImageError("Invalid image URL")
    # Do not lowercase/strip user data or do suffix/wildcard allowlist matching.
    if not isinstance(allowed_hosts, tuple) or host not in allowed_hosts:
        raise SafeImageError("Image host is not allowed")
    target = parsed.path or "/"
    if parsed.query:
        target += "?" + parsed.query
    return host, target


class _BoundedResolver:
    """Lazy daemon pool with admission bounded to running work, not an open queue.

    Daemon workers avoid making process shutdown wait forever for OS DNS. A timed
    out request never releases its admission slot until its lookup actually ends.
    """

    def __init__(self) -> None:
        self._slots = threading.BoundedSemaphore(DNS_WORKERS)
        self._queue: queue.Queue = queue.Queue(maxsize=DNS_WORKERS)
        self._start_lock = threading.Lock()
        self._threads: list[threading.Thread] = []

    def _start(self) -> None:
        with self._start_lock:
            # Retain partial startup too: a thread-start failure must not permit
            # a later call to spawn an extra set of resolver workers.
            while len(self._threads) < DNS_WORKERS:
                worker = threading.Thread(
                    target=self._worker, name=f"safe-image-dns-{len(self._threads)}", daemon=True,
                )
                worker.start()
                self._threads.append(worker)

    def _worker(self) -> None:
        while True:
            future, host = self._queue.get()
            try:
                if future.set_running_or_notify_cancel():
                    try:
                        result = socket.getaddrinfo(host, 443, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP)
                    except Exception:
                        # Never retain host/query/OS diagnostic text in a public error.
                        future.set_exception(SafeImageError("Image DNS resolution failed"))
                    else:
                        future.set_result(result)
            finally:
                self._slots.release()
                self._queue.task_done()

    def resolve(self, host: str, deadline: float) -> list:
        if not self._slots.acquire(blocking=False):
            raise SafeImageError("Image DNS resolver is busy")
        future: Future = Future()
        try:
            self._start()
            self._queue.put_nowait((future, host))
        except Exception:
            self._slots.release()
            raise SafeImageError("Image DNS resolution failed") from None
        try:
            return future.result(timeout=_remaining(deadline, DNS_TIMEOUT))
        except TimeoutError:
            future.cancel()  # Running work retains its slot until it actually exits.
            raise SafeImageError("Image DNS resolution timed out") from None


_RESOLVER = _BoundedResolver()


def _global_address(value: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    try:
        address = ipaddress.ip_address(value)
    except ValueError:
        raise SafeImageError("Image DNS address is not allowed") from None
    if (
        not address.is_global or address.is_multicast or address.is_unspecified
        or address.is_loopback or address.is_link_local or address.is_reserved
        or (isinstance(address, ipaddress.IPv4Address) and any(address in network for network in _SPECIAL_V4))
        or (isinstance(address, ipaddress.IPv6Address) and (
            address.ipv4_mapped is not None or address.scope_id is not None or address.is_site_local
            or any(address in network for network in _SPECIAL_V6)
        ))
    ):
        raise SafeImageError("Image DNS address is not allowed")
    return address


def _resolve(host: str, deadline: float) -> tuple[int, str]:
    results = _RESOLVER.resolve(host, deadline)
    if not results or len(results) > 64:
        raise SafeImageError("Image DNS resolution failed")
    selected = None
    for family, kind, protocol, _canonical, sockaddr in results:
        if family not in (socket.AF_INET, socket.AF_INET6) or kind != socket.SOCK_STREAM:
            raise SafeImageError("Image DNS address is not allowed")
        if protocol not in (0, socket.IPPROTO_TCP) or sockaddr[1] != 443:
            raise SafeImageError("Image DNS address is not allowed")
        address = _global_address(sockaddr[0])
        if address.version != (4 if family == socket.AF_INET else 6):
            raise SafeImageError("Image DNS address is not allowed")
        if family == socket.AF_INET6 and (len(sockaddr) != 4 or sockaddr[2] or sockaddr[3]):
            raise SafeImageError("Image DNS address is not allowed")
        if selected is None:
            selected = (family, str(address))
    _remaining(deadline, TOTAL_TIMEOUT)
    return selected


def _verify_peer(sock, address: str) -> None:
    try:
        peer = sock.getpeername()
        matches = ipaddress.ip_address(peer[0]) == ipaddress.ip_address(address) and peer[1] == 443
    except (OSError, ValueError, IndexError, TypeError):
        matches = False
    if not matches:
        raise SafeImageError("Image connection peer mismatch")


class _ReadBoundaryError(Exception):
    """Internal: HTTPResponse otherwise swallows ValueError during chunk parsing."""


class _DeadlineReader(io.RawIOBase):
    """Enforce wall deadline per TLS recv, including headers and chunk framing."""

    def __init__(self, sock, deadline: float) -> None:
        super().__init__()
        self.sock = sock
        self.deadline = deadline
        self.received = 0
        self.limit = MAX_HEADER_BYTES

    def readable(self) -> bool:
        return True

    def readinto(self, buffer) -> int:
        try:
            self.sock.settimeout(_remaining(self.deadline, READ_TIMEOUT))
            amount = self.sock.recv_into(buffer, min(len(buffer), self.limit - self.received + 1))
            self.received += amount
            if self.received > self.limit:
                raise SafeImageError("Image HTTP response is too large")
            _remaining(self.deadline, TOTAL_TIMEOUT)
            return amount
        except SafeImageError as error:
            raise _ReadBoundaryError(str(error)) from None


class _ResponseSocket:
    """Only the makefile interface needed by http.client.HTTPResponse."""

    def __init__(self, reader: _DeadlineReader) -> None:
        self.reader = reader

    def makefile(self, mode: str) -> io.BufferedReader:
        return io.BufferedReader(self.reader, buffer_size=8192)


def _single_header(response: http.client.HTTPResponse, name: str, *, required: bool = False) -> str | None:
    values = response.headers.get_all(name, [])
    if len(values) > 1 or (required and not values):
        raise SafeImageError("Invalid image HTTP headers")
    if not values:
        return None
    value = values[0]
    if any(ord(char) < 32 or ord(char) >= 127 for char in value):
        raise SafeImageError("Invalid image HTTP headers")
    return value.strip()


def _read_response(sock, deadline: float) -> tuple[bytes, str]:
    reader = _DeadlineReader(sock, deadline)
    response = http.client.HTTPResponse(_ResponseSocket(reader), method="GET")
    try:
        response.begin()
        _remaining(deadline, TOTAL_TIMEOUT)
        # Parsing email headers can tolerate malformed lines; fail closed instead.
        if response.headers.defects:
            raise SafeImageError("Invalid image HTTP headers")
        if response.status != 200:
            raise SafeImageError("Image HTTP status is not allowed")
        mime = _single_header(response, "Content-Type", required=True)
        if mime not in _FORMATS:
            raise SafeImageError("Image MIME type is not allowed")
        if _single_header(response, "Content-Encoding") is not None:
            raise SafeImageError("Image content encoding is not allowed")
        length = _single_header(response, "Content-Length")
        transfer = _single_header(response, "Transfer-Encoding")
        if transfer is not None and (transfer.lower() != "chunked" or length is not None):
            raise SafeImageError("Invalid image HTTP headers")
        expected = None
        if length is not None:
            if not re.fullmatch(r"[0-9]{1,10}", length):
                raise SafeImageError("Invalid image Content-Length")
            expected = int(length)
            if not 0 < expected <= MAX_BYTES:
                raise SafeImageError("Image body is too large")
        reader.limit = MAX_WIRE_BYTES
        body = bytearray()
        while True:
            _remaining(deadline, TOTAL_TIMEOUT)
            part = response.read(min(_CHUNK_SIZE, MAX_BYTES - len(body) + 1))
            _remaining(deadline, TOTAL_TIMEOUT)
            if not part:
                break
            body.extend(part)
            if len(body) > MAX_BYTES:
                raise SafeImageError("Image body is too large")
        if expected is not None and expected != len(body):
            raise SafeImageError("Image body length mismatch")
        if not body:
            raise SafeImageError("Invalid image data")
        return bytes(body), mime
    except _ReadBoundaryError as error:
        raise SafeImageError(str(error)) from None
    finally:
        response.close()
        reader.close()


def _download(host: str, target: str, family: int, address: str, deadline: float) -> tuple[bytes, str]:
    sock = None
    tls = None
    try:
        sock = socket.socket(family, socket.SOCK_STREAM, socket.IPPROTO_TCP)
        sock.settimeout(_remaining(deadline, CONNECT_TIMEOUT))
        destination = (address, 443) if family == socket.AF_INET else (address, 443, 0, 0)
        sock.connect(destination)  # Numeric IP only: socket.create_connection would resolve again.
        _verify_peer(sock, address)
        context = ssl.create_default_context()
        if not context.check_hostname or context.verify_mode != ssl.CERT_REQUIRED:
            raise SafeImageError("Image TLS verification failed")
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        sock.settimeout(_remaining(deadline, CONNECT_TIMEOUT))
        tls = context.wrap_socket(sock, server_hostname=host)
        _verify_peer(tls, address)
        tls.settimeout(_remaining(deadline, READ_TIMEOUT))
        request = (
            f"GET {target} HTTP/1.1\r\nHost: {host}\r\n"
            "Accept: image/jpeg, image/png, image/webp\r\nAccept-Encoding: identity\r\n"
            "Connection: close\r\nUser-Agent: SafeImageFetcher/1\r\n\r\n"
        ).encode("ascii")
        tls.sendall(request)
        return _read_response(tls, deadline)
    finally:
        if tls is not None:
            tls.close()
        if sock is not None:
            sock.close()


class _LimitedBuffer(io.BytesIO):
    def write(self, data) -> int:
        if self.tell() + len(data) > MAX_BYTES:
            raise SafeImageError("Normalized image is too large")
        return super().write(data)


def _check_image(image: Image.Image, expected_format: str) -> None:
    if image.format != expected_format:
        raise SafeImageError("Image MIME type does not match data")
    width, height = image.size
    if width <= 0 or height <= 0 or width > MAX_DIMENSION or height > MAX_DIMENSION or width * height > MAX_PIXELS:
        raise SafeImageError("Image dimensions are not allowed")
    if getattr(image, "is_animated", False) or getattr(image, "n_frames", 1) != 1:
        raise SafeImageError("Animated images are not allowed")


def _normalize(content: bytes, mime: str, deadline: float) -> dict:
    image_format, extension = _FORMATS[mime]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(content), formats=[image_format]) as image:
                _check_image(image, image_format)
                image.verify()
            _remaining(deadline, TOTAL_TIMEOUT)
            with Image.open(io.BytesIO(content), formats=[image_format]) as image:
                _check_image(image, image_format)
                image.load()
                _remaining(deadline, TOTAL_TIMEOUT)
                mode = "RGB" if image_format == "JPEG" else "RGBA"
                with image.convert(mode) as pixels:
                    # A brand-new image copies pixels alone, never image.info/EXIF/ICC/XMP.
                    with Image.new(mode, pixels.size) as clean:
                        clean.paste(pixels)
                        with _LimitedBuffer() as output:
                            options = {"quality": 90} if image_format in ("JPEG", "WEBP") else {}
                            clean.save(output, format=image_format, **options)
                            normalized = output.getvalue()
                width, height = image.size
        _remaining(deadline, TOTAL_TIMEOUT)
    except SafeImageError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise SafeImageError("Image dimensions are not allowed") from None
    except Exception:
        raise SafeImageError("Invalid image data") from None
    return {
        "content": normalized,
        "mime": mime,
        "extension": extension,
        "width": width,
        "height": height,
        "sha256": hashlib.sha256(normalized).hexdigest(),
    }


def fetch_image(url: str, *, allowed_hosts: tuple[str, ...], timeout_seconds: float = TOTAL_TIMEOUT) -> dict:
    """Return a validated, metadata-free image; caller owns all persistence.

    ``timeout_seconds`` optionally narrows (never extends) the default 30-second
    total network deadline, allowing a caller to enforce a larger batch deadline.
    DNS, TCP/TLS, and each read additionally have their own five-second ceiling.
    Pillow executes locally with input, dimension, frame and output bounds; its
    synchronous native codecs are checked around execution, not forcibly killed.
    """
    if (
        not isinstance(timeout_seconds, (int, float)) or isinstance(timeout_seconds, bool)
        or not 0 < timeout_seconds <= TOTAL_TIMEOUT or not math.isfinite(timeout_seconds)
    ):
        raise SafeImageError("Invalid image timeout")
    deadline = time.monotonic() + timeout_seconds
    host, target = _parse_url(url, allowed_hosts)
    try:
        family, address = _resolve(host, deadline)
        content, mime = _download(host, target, family, address, deadline)
    except SafeImageError:
        raise
    except ssl.SSLError:
        raise SafeImageError("Image TLS verification failed") from None
    except TimeoutError:
        raise SafeImageError("Image download timed out") from None
    except Exception:
        raise SafeImageError("Image download failed") from None
    return _normalize(content, mime, deadline)
