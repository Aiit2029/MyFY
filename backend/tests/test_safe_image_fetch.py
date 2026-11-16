"""Synthetic in-memory image fixtures; DNS, TCP and TLS are always replaced.

No application settings/models, business database, proxy, or real URL is used.
"""

import hashlib
import io
import socket
import ssl
import struct
import threading
import warnings
import zlib
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from PIL import Image, PngImagePlugin

from app.services import safe_image_fetch as fetch

HOST = "images.vendor.com"
URL = f"https://{HOST}/photo.png?signature=secret-value"
PUBLIC_IP = "8.8.8.8"
PUBLIC_IPV6 = "2606:4700:4700::1111"


@pytest.fixture(scope="module", autouse=True)
def isolated_database():
    # Override the application's database autouse fixture: these are pure tests.
    yield


@pytest.fixture(autouse=True)
def no_real_network(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Real network access is forbidden")

    monkeypatch.setattr(socket, "getaddrinfo", forbidden)
    monkeypatch.setattr(socket, "socket", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)


def image_bytes(image_format="PNG", *, size=(8, 6), **options):
    output = io.BytesIO()
    with Image.new("RGB", size, (33, 66, 99)) as image:
        image.save(output, format=image_format, **options)
    return output.getvalue()


def dns_record(address=PUBLIC_IP):
    if ":" in address:
        return socket.AF_INET6, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, 443, 0, 0)
    return socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, 443)


def response_bytes(body, *, mime="image/png", status="200 OK", headers=None, length=True):
    fields = [("Content-Type", mime)]
    if length:
        fields.append(("Content-Length", str(len(body))))
    fields.extend(headers or [])
    head = "HTTP/1.1 " + status + "\r\n" + "".join(f"{key}: {value}\r\n" for key, value in fields) + "\r\n"
    return head.encode("ascii") + body


@pytest.fixture
def network(monkeypatch):
    state = SimpleNamespace(
        response=response_bytes(image_bytes()), records=[dns_record()], lookups=[], sockets=[],
        sni=[], contexts=[], requests=[], fragment=8192, connect_error=None, tls_error=None,
        read_error=None, tcp_peer=None, tls_peer=None, connect_callback=None, read_callback=None,
    )
    create_context = ssl.create_default_context

    def resolve(*args):
        state.lookups.append(args)
        if len(state.lookups) > 1:
            # A re-resolution would be a rebinding into loopback.
            return [dns_record("127.0.0.1")]
        return state.records

    class FakeSocket:
        def __init__(self, family, kind, protocol):
            self.family, self.kind, self.protocol = family, kind, protocol
            self.closed = False
            self.position = 0
            self.timeouts = []
            self.destination = None
            self.tls = False
            state.sockets.append(self)

        def settimeout(self, timeout):
            assert 0 < timeout <= 5
            self.timeouts.append(timeout)

        def connect(self, destination):
            self.destination = destination
            if state.connect_callback:
                state.connect_callback()
            if state.connect_error:
                raise state.connect_error

        def getpeername(self):
            override = state.tls_peer if self.tls else state.tcp_peer
            return override or self.destination

        def sendall(self, data):
            state.requests.append(data)

        def recv_into(self, buffer, size):
            if state.read_callback:
                state.read_callback()
            if state.read_error:
                raise state.read_error
            part = state.response[self.position:self.position + min(size, state.fragment)]
            buffer[:len(part)] = part
            self.position += len(part)
            return len(part)

        def close(self):
            self.closed = True

    class FakeContext:
        def __init__(self):
            # Inspect a real default context; only wrapping/connect are fake.
            context = create_context()
            self.check_hostname = context.check_hostname
            self.verify_mode = context.verify_mode
            self.minimum_version = context.minimum_version
            state.contexts.append(self)

        def wrap_socket(self, sock, *, server_hostname):
            assert self.check_hostname
            assert self.verify_mode == ssl.CERT_REQUIRED
            assert self.minimum_version >= ssl.TLSVersion.TLSv1_2
            state.sni.append(server_hostname)
            if state.tls_error:
                raise state.tls_error
            sock.tls = True
            return sock

    monkeypatch.setattr(socket, "getaddrinfo", resolve)
    monkeypatch.setattr(socket, "socket", FakeSocket)
    monkeypatch.setattr(ssl, "create_default_context", FakeContext)
    return state


def fetch_one(**options):
    return fetch.fetch_image(URL, allowed_hosts=(HOST,), **options)


@pytest.mark.parametrize("url", [
    "", "http://images.vendor.com/a.png", "HTTPS://images.vendor.com/a.png",
    "https://IMAGES.vendor.com/a.png", "https://images.vendor.com:80/a.png",
    "https://images.vendor.com:444/a.png", "https://images.vendor.com:0443/a.png",
    "https://images.vendor.com:/a.png", "https://user@images.vendor.com/a.png",
    "https://user:pass@images.vendor.com/a.png", "https://images.vendor.com./a.png",
    "https://images.vendor.com/a.png#", "https://images.vendor.com/a.png#fragment",
    "https://images.vendor.com/a\\b.png", "https://images.vendor.com/a b.png",
    " https://images.vendor.com/a.png", "https://images.vendor.com/a.png\n",
    "https://images.vendor.com/a\x00.png", "https://images.vendor.com/a\x7f.png",
    "https://images.vendor.com/a%0d%0aHost:evil.png", "https://images.vendor.com/a%5cb.png",
    "https://images.vendor.com/%zz.png", "https://images.vendor.com/照片.png",
    "https://图像.vendor.com/a.png", "https://xn--fsqu00a.vendor.com/a.png",
    "https://127.0.0.1/a.png", "https://8.8.8.8/a.png", "https://127.1/a.png",
    "https://0177.0.0.1/a.png", "https://0x7f.0.0.1/a.png", "https://0x7f.0x0.0x0.0x1/a.png",
    "https://[2606:4700::1111]/a.png",
    "https://[::ffff:127.0.0.1]/a.png", "https://2130706433/a.png", "https://localhost/a.png",
    "https://cdn.local/a.png", "https://cdn.localhost/a.png", "https://cdn.internal/a.png",
    "https://cdn.test/a.png", "https://cdn.invalid/a.png", "https://cdn.home.arpa/a.png",
    "https://cdn.example.com/a.png", "https://cdn.onion/a.png", "https://cdn.alt/a.png",
    "https://-images.vendor.com/a.png", "https://images..vendor.com/a.png",
    "https://images_vendor.com/a.png", "https://" + "a" * 64 + ".vendor.com/a.png",
    "https://images.vendor.com/" + "a" * 2048,
])
def test_malformed_urls_rejected_before_dns(network, url):
    # Even an accidental allowlist entry cannot opt into forbidden URL syntax.
    with pytest.raises(fetch.SafeImageError, match="^Invalid image URL$"):
        fetch.fetch_image(url, allowed_hosts=(HOST, url.split("/")[2] if "/" in url else ""))
    assert network.lookups == [] and network.sockets == []


@pytest.mark.parametrize("allowed", [(), ("vendor.com",), ("*.vendor.com",), ("IMAGES.vendor.com",), [HOST]])
def test_exact_explicit_allowlist_only(network, allowed):
    with pytest.raises(fetch.SafeImageError, match="^Image host is not allowed$"):
        fetch.fetch_image(URL, allowed_hosts=allowed)
    assert not network.lookups


def test_fetch_contract_pins_ip_validates_tls_and_ignores_proxy_env(network, monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy"):
        monkeypatch.setenv(name, "http://127.0.0.1:8888")
    result = fetch_one()
    assert set(result) == {"content", "mime", "extension", "width", "height", "sha256"}
    assert (result["mime"], result["extension"], result["width"], result["height"]) == ("image/png", "png", 8, 6)
    assert result["sha256"] == hashlib.sha256(result["content"]).hexdigest()
    assert network.lookups == [(HOST, 443, socket.AF_UNSPEC, socket.SOCK_STREAM, socket.IPPROTO_TCP)]
    assert len(network.sockets) == 1 and network.sockets[0].destination == (PUBLIC_IP, 443)
    assert network.sni == [HOST]
    assert network.requests[0].startswith(b"GET /photo.png?signature=secret-value HTTP/1.1\r\n")
    assert b"\r\nHost: images.vendor.com\r\n" in network.requests[0]
    assert b"Accept-Encoding: identity\r\n" in network.requests[0]
    assert all(sock.closed for sock in network.sockets)


def test_explicit_port_443_and_empty_path(network):
    fetch.fetch_image("https://images.vendor.com:443", allowed_hosts=(HOST,))
    assert network.requests[0].startswith(b"GET / HTTP/1.1\r\nHost: images.vendor.com\r\n")


def test_global_ipv6_numeric_connect(network):
    network.records = [dns_record(PUBLIC_IPV6)]
    fetch_one()
    assert network.sockets[0].destination == (PUBLIC_IPV6, 443, 0, 0)
    assert network.sni == [HOST]


@pytest.mark.parametrize("address", [
    "127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.2", "169.254.169.254", "0.0.0.0",
    "100.64.0.1", "192.0.0.9", "192.0.2.1", "192.88.99.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fc00::1", "fe80::1", "fec0::1", "ff02::1", "2001:db8::1",
    "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:0808:0808::1", "3fff::1", "2001:3::1",
])
@pytest.mark.parametrize("mixed", [False, True])
def test_unsafe_or_mixed_dns_answer_rejected_before_connect(network, address, mixed):
    network.records = ([dns_record()] if mixed else []) + [dns_record(address)]
    with pytest.raises(fetch.SafeImageError, match="^Image DNS address is not allowed$"):
        fetch_one()
    assert len(network.lookups) == 1 and network.sockets == []


@pytest.mark.parametrize("records", [[], [dns_record()] * 65])
def test_empty_or_excessive_dns_answer_rejected(network, records):
    network.records = records
    with pytest.raises(fetch.SafeImageError, match="^Image DNS resolution failed$"):
        fetch_one()
    assert network.sockets == []


def test_dns_failure_does_not_leak_details(network, monkeypatch):
    def failure(*args):
        raise socket.gaierror("secret-value https://user:password@private.invalid")

    monkeypatch.setattr(socket, "getaddrinfo", failure)
    with pytest.raises(fetch.SafeImageError, match="^Image DNS resolution failed$") as error:
        fetch_one()
    assert "secret" not in str(error.value)
    assert not network.sockets


@pytest.mark.parametrize("phase", ["tcp_peer", "tls_peer"])
def test_peer_must_match_pinned_address_before_request(network, phase):
    setattr(network, phase, ("1.1.1.1", 443))
    with pytest.raises(fetch.SafeImageError, match="^Image connection peer mismatch$"):
        fetch_one()
    assert network.requests == []
    assert all(sock.closed for sock in network.sockets)


def test_failed_connect_never_retries_or_resolves_again(network):
    network.records.append(dns_record("1.1.1.1"))
    network.connect_error = OSError("secret-value")
    with pytest.raises(fetch.SafeImageError, match="^Image download failed$"):
        fetch_one()
    assert len(network.lookups) == len(network.sockets) == 1
    assert network.sockets[0].closed


def test_bad_tls_certificate_rejected_and_closed(network):
    network.tls_error = ssl.SSLCertVerificationError("certificate secret-value")
    with pytest.raises(fetch.SafeImageError, match="^Image TLS verification failed$"):
        fetch_one()
    assert not network.requests and network.sockets[0].closed


def test_insecure_context_cannot_be_used(network, monkeypatch):
    monkeypatch.setattr(ssl, "create_default_context", lambda: SimpleNamespace(check_hostname=False))
    with pytest.raises(fetch.SafeImageError, match="^Image TLS verification failed$"):
        fetch_one()
    assert network.sni == []


@pytest.mark.parametrize("status", ["301 Moved", "302 Found", "307 Temporary Redirect", "308 Permanent Redirect",
                                    "201 Created", "204 No Content", "400 Bad Request", "404 Not Found", "500 Error"])
def test_redirects_and_non_200_never_follow(network, status):
    network.response = response_bytes(b"", status=status, headers=[("Location", "https://127.0.0.1/private")])
    with pytest.raises(fetch.SafeImageError, match="^Image HTTP status is not allowed$"):
        fetch_one()
    assert len(network.lookups) == len(network.requests) == len(network.sockets) == 1


@pytest.mark.parametrize("mime", ["image/gif", "image/svg+xml", "text/html", "application/octet-stream", "",
                                  "image/png; charset=utf-8", "image/jpg", "image/x-png"])
def test_invalid_mime_rejected(network, mime):
    network.response = response_bytes(image_bytes(), mime=mime)
    with pytest.raises(fetch.SafeImageError, match="^Image MIME type is not allowed$"):
        fetch_one()


@pytest.mark.parametrize("encoding", ["gzip", "br", "deflate", "identity", ""])
def test_any_content_encoding_is_rejected(network, encoding):
    network.response = response_bytes(image_bytes(), headers=[("Content-Encoding", encoding)])
    with pytest.raises(fetch.SafeImageError, match="^Image content encoding is not allowed$"):
        fetch_one()


@pytest.mark.parametrize("header", [
    ("Content-Type", "image/jpeg"), ("Content-Length", "32"), ("Transfer-Encoding", "chunked"),
])
def test_duplicate_or_ambiguous_headers_rejected(network, header):
    network.response = response_bytes(image_bytes(), headers=[header])
    with pytest.raises(fetch.SafeImageError, match="^Invalid image HTTP headers$"):
        fetch_one()


@pytest.mark.parametrize("length", ["-1", "+5", "1.0", "1, 1", "NaN", "9" * 1000, "0", str(fetch.MAX_BYTES + 1)])
def test_invalid_or_unbounded_content_length(network, length):
    network.response = response_bytes(b"x", length=False, headers=[("Content-Length", length)])
    with pytest.raises(fetch.SafeImageError, match="^(Invalid image Content-Length|Image body is too large)$"):
        fetch_one()


def test_truncated_content_length_rejected(network):
    network.response = response_bytes(image_bytes(), length=False, headers=[("Content-Length", "10000")])
    with pytest.raises(fetch.SafeImageError, match="^Image body length mismatch$"):
        fetch_one()


def test_missing_length_is_bounded_streaming(network):
    network.response = response_bytes(image_bytes(), length=False)
    assert fetch_one()["width"] == 8


@pytest.mark.parametrize("chunked", [False, True])
def test_body_streaming_cap_enforced_without_content_length(network, chunked):
    body = b"x" * (fetch.MAX_BYTES + 1)
    if chunked:
        body = f"{len(body):x}\r\n".encode() + body + b"\r\n0\r\n\r\n"
    network.response = response_bytes(body, length=False, headers=[("Transfer-Encoding", "chunked")] if chunked else [])
    with pytest.raises(fetch.SafeImageError, match="^Image body is too large$"):
        fetch_one()
    assert all(sock.closed for sock in network.sockets)


def test_valid_chunked_body(network):
    content = image_bytes()
    body = b"".join(f"{len(part):x}\r\n".encode() + part + b"\r\n" for part in (content[:20], content[20:]))
    network.response = response_bytes(body + b"0\r\n\r\n", length=False, headers=[("Transfer-Encoding", "chunked")])
    assert fetch_one()["mime"] == "image/png"


def test_unsupported_transfer_encoding(network):
    network.response = response_bytes(b"x", length=False, headers=[("Transfer-Encoding", "gzip")])
    with pytest.raises(fetch.SafeImageError, match="^Invalid image HTTP headers$"):
        fetch_one()


def test_oversized_http_headers(network):
    network.response = response_bytes(image_bytes(), headers=[("X-Padding", "a" * fetch.MAX_HEADER_BYTES)])
    with pytest.raises(fetch.SafeImageError, match="^Image HTTP response is too large$"):
        fetch_one()


def test_chunk_framing_wire_overhead_is_also_capped(network, monkeypatch):
    monkeypatch.setattr(fetch, "MAX_WIRE_BYTES", 12000)
    body = b"1;" + b"x" * 16000 + b"\r\na\r\n0\r\n\r\n"
    network.response = response_bytes(body, length=False, headers=[("Transfer-Encoding", "chunked")])
    with pytest.raises(fetch.SafeImageError, match="^Image HTTP response is too large$"):
        fetch_one()


@pytest.mark.parametrize("timeout", [0, -1, 31, float("inf"), float("nan"), True, "1"])
def test_timeout_cannot_extend_global_budget(network, timeout):
    with pytest.raises(fetch.SafeImageError, match="^Invalid image timeout$"):
        fetch_one(timeout_seconds=timeout)
    assert not network.lookups


def test_socket_timeout_does_not_leak_details(network):
    network.read_error = TimeoutError("secret-value")
    with pytest.raises(fetch.SafeImageError, match="^Image download timed out$"):
        fetch_one()
    assert network.sockets[0].closed


@pytest.mark.parametrize("phase", ["headers", "body", "connect"])
def test_total_deadline_applies_even_with_progress_each_read(network, monkeypatch, phase):
    clock = SimpleNamespace(now=100.0)
    monkeypatch.setattr(fetch, "time", SimpleNamespace(monotonic=lambda: clock.now))
    network.fragment = 1
    if phase == "body":
        prefix_size = network.response.index(b"\r\n\r\n") + 4

        def progress():
            if network.sockets[0].position >= prefix_size:
                clock.now += 0.2

        network.read_callback = progress
    elif phase == "headers":
        network.read_callback = lambda: setattr(clock, "now", clock.now + 0.2)
    else:
        network.connect_callback = lambda: setattr(clock, "now", clock.now + 2)
    with pytest.raises(fetch.SafeImageError, match="^Image download deadline exceeded$"):
        fetch_one(timeout_seconds=1.0)
    assert clock.now <= 102
    assert network.sockets[0].closed


def test_dns_timeout_pool_stays_bounded_without_unlimited_queue(monkeypatch):
    resolver = fetch._BoundedResolver()
    monkeypatch.setattr(fetch, "_RESOLVER", resolver)
    monkeypatch.setattr(fetch, "DNS_TIMEOUT", 0.05)
    entered = threading.Barrier(fetch.DNS_WORKERS + 1)
    release = threading.Event()
    calls = []

    def blocked(*args):
        calls.append(args)
        entered.wait(timeout=2)
        release.wait(timeout=5)
        return [dns_record()]

    monkeypatch.setattr(socket, "getaddrinfo", blocked)
    with ThreadPoolExecutor(max_workers=fetch.DNS_WORKERS) as callers:
        futures = [callers.submit(fetch_one) for _ in range(fetch.DNS_WORKERS)]
        try:
            entered.wait(timeout=2)
            for future in futures:
                with pytest.raises(fetch.SafeImageError, match="^Image DNS resolution timed out$"):
                    future.result(timeout=2)
            for _ in range(20):
                with pytest.raises(fetch.SafeImageError, match="^Image DNS resolver is busy$"):
                    fetch_one()
            assert len(calls) == fetch.DNS_WORKERS
        finally:
            release.set()
            resolver._queue.join()


@pytest.mark.parametrize("image_format,mime,extension", [("JPEG", "image/jpeg", "jpg"),
                                                         ("PNG", "image/png", "png"),
                                                         ("WEBP", "image/webp", "webp")])
def test_only_allowed_formats_reencode_strip_metadata_and_trailing_payload(network, image_format, mime, extension):
    exif = Image.Exif()
    exif[0x010E] = "private metadata marker"
    options = {"exif": exif}
    if image_format == "PNG":
        pnginfo = PngImagePlugin.PngInfo()
        pnginfo.add_text("Comment", "private metadata marker")
        options["pnginfo"] = pnginfo
    content = image_bytes(image_format, **options) + b"<script>trailing polyglot payload</script>"
    network.response = response_bytes(content, mime=mime)
    result = fetch_one()
    assert result["extension"] == extension and result["mime"] == mime
    assert result["sha256"] == hashlib.sha256(result["content"]).hexdigest()
    assert b"private metadata marker" not in result["content"]
    assert b"trailing polyglot payload" not in result["content"]
    assert result["content"] != content
    with Image.open(io.BytesIO(result["content"])) as output:
        output.load()
        assert output.format == image_format and output.size == (8, 6)
        assert not output.getexif()
        assert not ({"exif", "icc_profile", "xmp", "Comment"} & output.info.keys())


@pytest.mark.parametrize("content", [b"", b"not an image", b"<svg xmlns='http://www.w3.org/2000/svg'/>",
                                     image_bytes("GIF"), image_bytes("BMP"), image_bytes("JPEG"), image_bytes()[:40]])
def test_invalid_image_or_mime_mismatch(network, content):
    network.response = response_bytes(content, length=False)
    with pytest.raises(fetch.SafeImageError, match="^(Invalid image data|Image MIME type does not match data)$"):
        fetch_one()


def test_truncated_jpeg_fails_full_pixel_load(network):
    network.response = response_bytes(image_bytes("JPEG")[:-4], mime="image/jpeg")
    with pytest.raises(fetch.SafeImageError, match="^Invalid image data$"):
        fetch_one()


def test_response_without_mime_rejected(network):
    network.response = b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\nx"
    with pytest.raises(fetch.SafeImageError, match="^Invalid image HTTP headers$"):
        fetch_one()


@pytest.mark.parametrize("record", [
    (9999, socket.SOCK_STREAM, 0, "", (PUBLIC_IP, 443)),
    (socket.AF_INET, socket.SOCK_DGRAM, 0, "", (PUBLIC_IP, 443)),
    (socket.AF_INET, socket.SOCK_STREAM, 17, "", (PUBLIC_IP, 443)),
    (socket.AF_INET, socket.SOCK_STREAM, 0, "", (PUBLIC_IP, 80)),
    (socket.AF_INET, socket.SOCK_STREAM, 0, "", ("not-an-ip", 443)),
    (socket.AF_INET, socket.SOCK_STREAM, 0, "", (PUBLIC_IPV6, 443)),
    (socket.AF_INET6, socket.SOCK_STREAM, 0, "", (PUBLIC_IPV6, 443, 0, 1)),
    (socket.AF_INET6, socket.SOCK_STREAM, 0, "", (PUBLIC_IPV6 + "%1", 443, 0, 0)),
])
def test_malformed_dns_address_records_rejected(network, record):
    network.records = [record]
    with pytest.raises(fetch.SafeImageError, match="^Image DNS address is not allowed$"):
        fetch_one()
    assert network.sockets == []


def test_chunk_header_deadline_not_swallowed_by_http_parser(network, monkeypatch):
    clock = SimpleNamespace(now=100.0)
    monkeypatch.setattr(fetch, "time", SimpleNamespace(monotonic=lambda: clock.now))
    network.response = response_bytes(b"1;" + b"a" * 200 + b"\r\nx\r\n0\r\n\r\n", length=False,
                                      headers=[("Transfer-Encoding", "chunked")])
    prefix_size = network.response.index(b"\r\n\r\n") + 4
    network.fragment = 1

    def progress():
        if network.sockets[0].position >= prefix_size:
            clock.now += 0.2

    network.read_callback = progress
    with pytest.raises(fetch.SafeImageError, match="^Image download deadline exceeded$"):
        fetch_one(timeout_seconds=1)


def test_corrupt_png_fails_verify(network):
    content = bytearray(image_bytes())
    content[-5] ^= 0xFF
    network.response = response_bytes(content)
    with pytest.raises(fetch.SafeImageError, match="^Invalid image data$"):
        fetch_one()


def png_with_size(width, height):
    content = bytearray(image_bytes())
    content[16:24] = struct.pack(">II", width, height)
    content[29:33] = struct.pack(">I", zlib.crc32(content[12:29]))
    return bytes(content)


@pytest.mark.parametrize("size", [(4097, 1), (1, 4097), (4096, 4096), (100000, 100000)])
def test_dimensions_pixels_and_real_decompression_bomb_rejected(network, size):
    network.response = response_bytes(png_with_size(*size))
    with pytest.raises(fetch.SafeImageError, match="^Image dimensions are not allowed$"):
        fetch_one()


def test_bomb_warning_promoted_to_error_without_global_pillow_mutation(network, monkeypatch):
    # Lower only in this synthetic test to exercise Pillow's warning branch.
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 40)
    before = list(warnings.filters)
    with pytest.raises(fetch.SafeImageError, match="^Image dimensions are not allowed$"):
        fetch_one()
    assert Image.MAX_IMAGE_PIXELS == 40 and warnings.filters == before


@pytest.mark.parametrize("image_format,mime", [("PNG", "image/png"), ("WEBP", "image/webp")])
def test_animation_rejected(network, image_format, mime):
    output = io.BytesIO()
    with Image.new("RGB", (8, 8), "red") as first, Image.new("RGB", (8, 8), "blue") as second:
        first.save(output, format=image_format, save_all=True, append_images=[second], duration=50, loop=0)
    network.response = response_bytes(output.getvalue(), mime=mime)
    with pytest.raises(fetch.SafeImageError, match="^Animated images are not allowed$"):
        fetch_one()


def test_normalized_output_limit_is_enforced_during_write(network, monkeypatch):
    real_save = Image.Image.save

    def too_large(image, output, *args, **kwargs):
        if isinstance(output, fetch._LimitedBuffer):
            output.write(b"x" * fetch.MAX_BYTES)
            output.write(b"x")
        else:
            real_save(image, output, *args, **kwargs)

    monkeypatch.setattr(Image.Image, "save", too_large)
    with pytest.raises(fetch.SafeImageError, match="^Normalized image is too large$"):
        fetch_one()


def test_small_caller_deadline_checked_after_normalization(network, monkeypatch):
    clock = SimpleNamespace(now=100.0)
    monkeypatch.setattr(fetch, "time", SimpleNamespace(monotonic=lambda: clock.now))
    real_save = Image.Image.save

    def slow_save(*args, **kwargs):
        real_save(*args, **kwargs)
        clock.now += 2

    monkeypatch.setattr(Image.Image, "save", slow_save)
    with pytest.raises(fetch.SafeImageError, match="^Image download deadline exceeded$"):
        fetch_one(timeout_seconds=1)


def test_error_class_is_value_error():
    assert issubclass(fetch.SafeImageError, ValueError)
