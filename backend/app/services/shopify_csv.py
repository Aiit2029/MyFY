"""Strict, deterministic normalization of conventional English Shopify product CSVs.

No database imports, filesystem access, DNS or network I/O. Errors invalidate the
whole result: callers must never partially commit a malformed export.
"""

import csv
import hashlib
import io
import ipaddress
import json
import re
from decimal import ROUND_HALF_UP, Context, Decimal, localcontext
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlsplit

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 2000
MAX_PRODUCTS = 200
MAX_VARIANTS = 100
MAX_COLUMNS = 256
MAX_TEXT_BYTES = 60000
MAX_URL_LENGTH = 2048
MAX_INT = 2147483647
REQUIRED_HEADERS = ("Handle", "Title", "Variant Price")
GROUP_FIELDS = {
    "Title": ("title", 255),
    "Body (HTML)": ("body_html", None),
    "Vendor": ("vendor", 64),
    "Tags": ("tags", None),
    "SEO Title": ("meta_title", 255),
    "SEO Description": ("meta_description", None),
    "Status": ("source_status", 16),
}
OPTION_HEADERS = tuple(f"Option{i} {part}" for i in range(1, 4) for part in ("Name", "Value"))
VARIANT_HEADERS = (
    "Variant SKU",
    "Variant Price",
    "Variant Compare At Price",
    "Cost per item",
    "Variant Inventory Qty",
    "Variant Grams",
    "Variant Weight Unit",
    "Variant Barcode",
    *OPTION_HEADERS,
)
IMAGE_HEADERS = ("Image Src", "Image Position", "Image Alt Text", "Variant Image")
SUPPORTED_HEADERS = {"Handle", *GROUP_FIELDS, *VARIANT_HEADERS, *IMAGE_HEADERS}
# Aliases are intentionally not mapped: mixing schema versions must not lose data.
INCOMPATIBLE_HEADERS = {
    "URL handle",
    "Product title",
    "Description",
    "Price",
    "Compare-at price",
    "SKU",
    "Barcode",
    "Inventory quantity",
    "Inventory tracker",
    "Weight value (grams)",
    "Weight unit for display",
    "Product image URL",
    "Image URL",
    "Image position",
    "Image alt text",
    "Variant image URL",
    "Variant Weight",
    "Option1 Linked To",
    "Option2 Linked To",
    "Option3 Linked To",
}
_DECIMAL = re.compile(r"[0-9]+(?:\.[0-9]{1,2})?\Z", re.ASCII)
_INTEGER = re.compile(r"[0-9]+\Z", re.ASCII)
_HANDLE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z", re.ASCII)
_HOST_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\Z", re.ASCII)


def _issue(items: list, row: int, field: str, message: str) -> None:
    items.append({"row": row, "field": field, "message": message})


def _has_controls(value: str) -> bool:
    return any((ord(c) < 32 and c not in "\t\r\n") or ord(c) == 127 for c in value)


def _quote_error(text: str) -> int | None:
    """DictReader(strict=True) still accepts a quote inside an unquoted field."""
    state = "start"
    row = 1
    record_started = False
    for char in text:
        if state != "quoted" and char in "\r\n":
            if record_started:
                row += 1
            record_started = False
        else:
            record_started = True
        if state == "quoted":
            if char == '"':
                state = "closed"
        elif state == "closed":
            if char == '"':
                state = "quoted"
            elif char == ",":
                state = "start"
            elif char in "\r\n":
                state = "start"
            else:
                return row
        elif char == '"':
            if state != "start":
                return row
            state = "quoted"
        elif char == ",":
            state = "start"
        elif char in "\r\n":
            state = "start"
        else:
            state = "unquoted"
    return row if state == "quoted" else None


class _PlainHTML(HTMLParser):
    """Discard all markup/attributes, and suppress active-content containers."""

    BLOCKS = {"p", "div", "br", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "hr"}
    DROP = {"script", "style", "iframe", "object", "embed", "svg", "math", "template", "noscript"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.suppressed: list[str] = []

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in self.DROP:
            self.suppressed.append(tag)
        elif not self.suppressed and tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_startendtag(self, tag: str, attrs: list) -> None:
        if not self.suppressed and tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in self.suppressed:
            self.suppressed = self.suppressed[: self.suppressed.index(tag)]
        elif not self.suppressed and tag in self.BLOCKS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.suppressed:
            self.parts.append(data)


def _safe_body(value: str) -> str:
    parser = _PlainHTML()
    try:
        parser.feed(value)
        parser.close()
        plain = "".join(parser.parts)
    except (AssertionError, ValueError):
        # HTMLParser can reject malformed declarations; escaped literal text is
        # preferable to an uncaught exception or retaining arbitrary markup.
        plain = value
    lines = [" ".join(line.split()) for line in plain.splitlines()]
    return "".join(f"<p>{escape(line, quote=True)}</p>" for line in lines if line)


def _money(value: str, row: int, field: str, errors: list, *, required: bool = False) -> str:
    if not value:
        if required:
            _issue(errors, row, field, "A variant requires a price; zero is allowed.")
        return "0.00"
    if not _DECIMAL.fullmatch(value) or len(value.split(".")[0]) > 10:
        _issue(errors, row, field, "Expected a nonnegative decimal <=9999999999.99 with at most 2 decimal places.")
        return "0.00"
    return format(Decimal(value), ".2f")


def _integer(value: str, row: int, field: str, errors: list, *, minimum: int = 0, default: int = 0) -> int:
    if not value:
        return default
    if not _INTEGER.fullmatch(value) or len(value) > 10 or not minimum <= int(value) <= MAX_INT:
        _issue(errors, row, field, f"Expected a whole number between {minimum} and {MAX_INT}.")
        return default
    return int(value)


def _image_url(value: str) -> bool:
    """Syntactic public-DNS-name policy only, not a DNS/public-resolution claim."""
    if len(value) > MAX_URL_LENGTH or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in value):
        return False
    if "\\" in value:
        return False
    try:
        parsed = urlsplit(value)
        host = parsed.hostname or ""
        if parsed.scheme != "https" or parsed.username is not None or parsed.password is not None:
            return False
        if parsed.port not in (None, 443) or parsed.fragment or not host.isascii():
            return False
        if not host or len(host) > 253 or host.endswith("."):
            return False
        try:
            ipaddress.ip_address(host)
            return False
        except ValueError:
            pass
        labels = host.lower().split(".")
        if len(labels) < 2 or not all(_HOST_LABEL.fullmatch(label) for label in labels):
            return False
        # Also excludes legacy integer/octal/hex IP spellings and special-use names.
        if not re.fullmatch(r"[a-z]{2,63}", labels[-1], re.ASCII):
            return False
        if labels[-1] in {"localhost", "local", "internal", "lan", "home", "test", "invalid", "example", "onion"}:
            return False
        if host.lower() in {"example.com", "example.net", "example.org"} or host.lower().endswith(
            (".example.com", ".example.net", ".example.org", ".home.arpa", ".in-addr.arpa", ".ip6.arpa")
        ):
            return False
        return True
    except ValueError:
        return False


def _text_limit(value: str, limit: int | None, row: int, field: str, errors: list) -> None:
    if limit is not None and len(value) > limit:
        _issue(errors, row, field, f"Maximum length is {limit} characters.")
    if limit is None and len(value.encode("utf-8")) > MAX_TEXT_BYTES:
        _issue(errors, row, field, f"Maximum UTF-8 size is {MAX_TEXT_BYTES} bytes.")


def _add_images(
    data: dict, product: dict, row: int, variant_position: int | None, errors: list, warnings: list
) -> None:
    src = data.get("Image Src", "")
    alt = data.get("Image Alt Text", "")
    position_raw = data.get("Image Position", "")
    if (alt or position_raw) and not src:
        if position_raw and not alt and not data.get("Variant Image") and variant_position is not None:
            _integer(position_raw, row, "Image Position", errors, minimum=1)
            _issue(
                warnings,
                row,
                "Image Position",
                "Orphan image position on variant row ignored: no source URL or alt text; no image inferred.",
            )
        else:
            _issue(errors, row, "Image Src", "Image Position/Alt Text require Image Src on the same row.")
    _text_limit(alt, 255, row, "Image Alt Text", errors)
    for field, url, linked_variant in (
        ("Image Src", src, None),
        ("Variant Image", data.get("Variant Image", ""), variant_position),
    ):
        if not url:
            continue
        if field == "Variant Image" and variant_position is None:
            _issue(errors, row, field, "Variant Image requires a variant (including Variant Price) on the same row.")
            continue
        if not _image_url(url):
            _issue(
                errors,
                row,
                field,
                "Expected HTTPS public DNS hostname, no credentials/IP/local host/fragment; max 2048 chars.",
            )
            continue
        position = (
            _integer(
                position_raw,
                row,
                "Image Position",
                errors,
                minimum=1,
                default=sum(image["variant_position"] is None for image in product["images"]) + 1,
            )
            if field == "Image Src"
            else variant_position
        )
        image = {
            "src": url,
            "position": position,
            "alt": alt if field == "Image Src" else "",
            "variant_position": linked_variant,
        }
        existing = next(
            (item for item in product["images"] if item["src"] == url and item["variant_position"] == linked_variant),
            None,
        )
        if existing is not None:
            if existing["alt"] != image["alt"] or (position_raw and existing["position"] != position):
                _issue(errors, row, field, "Conflicting metadata for the same image URL.")
            continue
        if field == "Image Src" and any(
            item["variant_position"] is None and item["position"] == position for item in product["images"]
        ):
            _issue(errors, row, "Image Position", "Different product images cannot share a position.")
        product["images"].append(image)
        _issue(warnings, row, field, "URL metadata only: no image is downloaded or added to the media library.")


def parse_shopify_csv(content: bytes) -> dict:
    """Return only products/errors/warnings/row_count/digest; never commit data.

    Diagnostic row numbers are logical CSV records (header=1), not physical text
    lines, so embedded newlines do not alter data-row numbering. Invalid UTF-8,
    oversized input, or invalid headers return row_count=0. Otherwise row_count
    counts parsed nonblank data records (including invalid records), capped at
    MAX_ROWS + 1 when the row limit is exceeded.
    """
    if not isinstance(content, bytes):
        raise TypeError("content must be bytes")
    result = {
        "products": [],
        "errors": [],
        "warnings": [],
        "row_count": 0,
        "digest": hashlib.sha256(content).hexdigest(),
    }
    errors, warnings = result["errors"], result["warnings"]
    if len(content) > MAX_BYTES:
        _issue(errors, 0, "file", "CSV exceeds the 2 MiB limit.")
        return result
    try:
        text = content.decode("utf-8-sig", errors="strict")
    except UnicodeDecodeError:
        _issue(errors, 0, "encoding", "Expected UTF-8 (optional BOM); decoding failed.")
        return result
    quote_row = _quote_error(text)
    if quote_row is not None:
        _issue(errors, quote_row, "csv", "Malformed CSV quoting or unclosed quoted field.")
        return result
    reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
    try:
        headers = reader.fieldnames
    except csv.Error:
        _issue(errors, 1, "csv", "Cannot parse CSV header.")
        return result
    if not headers:
        _issue(errors, 1, "headers", "CSV header is required.")
        return result
    if len(headers) > MAX_COLUMNS:
        _issue(errors, 1, "headers", f"Maximum {MAX_COLUMNS} columns are supported.")
        return result
    seen_headers: set[str] = set()
    for header in headers:
        if not header or header != header.strip() or _has_controls(header):
            _issue(
                errors,
                1,
                "headers",
                "Header names must be nonempty and have no surrounding whitespace/control characters.",
            )
        if header.casefold() in seen_headers:
            _issue(errors, 1, header, "Duplicate header (including case-only duplicates).")
        seen_headers.add(header.casefold())
        if (
            not header.isascii()
            or header in INCOMPATIBLE_HEADERS
            or any(header.casefold() == known.casefold() and header != known for known in SUPPORTED_HEADERS)
        ):
            _issue(errors, 1, header, "Incompatible/localized header: use the conventional English Shopify CSV schema.")
    for header in REQUIRED_HEADERS:
        if header not in headers:
            _issue(
                errors,
                1,
                header,
                "Required conventional Shopify header is missing (new/localized schemas are unsupported).",
            )
    if errors:
        return result

    groups: dict[str, dict] = {}
    raw_groups: dict[str, dict] = {}
    option_names: dict[str, list[str]] = {}
    tuples: dict[str, set[tuple]] = {}
    skus: dict[str, int] = {}
    first_rows: dict[str, int] = {}
    try:
        for row, raw in enumerate(reader, start=2):
            result["row_count"] += 1
            if result["row_count"] > MAX_ROWS:
                _issue(errors, row, "file", f"Maximum {MAX_ROWS} data rows are supported.")
                break
            if None in raw or any(value is None for value in raw.values()):
                _issue(errors, row, "csv", "Row has more or fewer cells than the header; delimiters must be balanced.")
                continue
            data = {key: value.strip() for key, value in raw.items()}
            for field, value in data.items():
                if _has_controls(raw[field]):
                    _issue(errors, row, field, "Control characters are not allowed.")
                if field in {"Image Src", "Variant Image"} and any(c in raw[field] for c in "\r\n\t"):
                    _issue(errors, row, field, "URL metadata must not contain tabs or line breaks.")
                if field not in SUPPORTED_HEADERS and value:
                    _issue(
                        warnings, row, field, "Unsupported column is not imported; review before accepting data loss."
                    )
            handle = data["Handle"]
            if not handle or len(handle) > 255 or not _HANDLE.fullmatch(handle):
                _issue(
                    errors,
                    row,
                    "Handle",
                    "Expected a lowercase letter/digit/hyphen Shopify handle, max 255 characters.",
                )
                continue
            first = handle not in groups
            if first:
                if len(groups) >= MAX_PRODUCTS:
                    _issue(errors, row, "Handle", f"Maximum {MAX_PRODUCTS} products are supported.")
                    break
                product = {
                    "handle": handle,
                    "title": "",
                    "body_html": "",
                    "vendor": "",
                    "tags": [],
                    "options": [],
                    "meta_title": "",
                    "meta_description": "",
                    "source_status": "",
                    "variants": [],
                    "images": [],
                }
                groups[handle] = product
                raw_groups[handle] = {}
                first_rows[handle] = row
                option_names[handle] = [data.get(f"Option{i} Name", "") for i in range(1, 4)]
                tuples[handle] = set()
                if not data["Title"]:
                    _issue(errors, row, "Title", "The first row for each handle requires a title.")
                names = option_names[handle]
                if len([name for name in names if name]) != len({name.casefold() for name in names if name}):
                    _issue(errors, row, "options", "Option names must be distinct.")
                if any(names[i] and not names[i - 1] for i in (1, 2)):
                    _issue(errors, row, "options", "Options must be contiguous starting with Option1.")
                for i, name in enumerate(names, 1):
                    _text_limit(name, 64, row, f"Option{i} Name", errors)
                    if name:
                        product["options"].append({"name": name, "values": [], "position": i})
            product = groups[handle]
            for field, (key, limit) in GROUP_FIELDS.items():
                value = data.get(field, "")
                if not value:
                    continue
                if key != "body_html":
                    _text_limit(value, limit, row, field, errors)
                canonical = (
                    list(dict.fromkeys(tag.strip() for tag in value.split(",") if tag.strip()))
                    if key == "tags"
                    else value
                )
                if field in raw_groups[handle] and raw_groups[handle][field] != canonical:
                    _issue(errors, row, field, "Conflicting nonempty product-level value for the same handle.")
                    continue
                if field in raw_groups[handle]:
                    continue
                raw_groups[handle][field] = canonical
                if key == "body_html":
                    product[key] = _safe_body(value)
                    _text_limit(product[key], None, row, field, errors)
                    if len(value.encode("utf-8")) > MAX_TEXT_BYTES:
                        _issue(
                            warnings,
                            row,
                            field,
                            "Large source HTML sanitized before storage; nothing truncated; normalized limit enforced.",
                        )
                    if product[key] != value:
                        _issue(
                            warnings,
                            row,
                            field,
                            "Description converted to escaped plain paragraphs; "
                            "formatting, attributes and scripting removed.",
                        )
                else:
                    product[key] = canonical
                if key == "source_status":
                    if value not in {"active", "draft", "archived"}:
                        _issue(errors, row, field, "Expected active, draft or archived.")
                    _issue(
                        warnings,
                        row,
                        field,
                        "Source status is metadata only; imported products must be created as drafts (status=0).",
                    )
            is_variant = (
                first or any(data.get(field, "") for field in VARIANT_HEADERS) or bool(data.get("Variant Image"))
            )
            variant_position = None
            if is_variant:
                variant_position = len(product["variants"]) + 1
                if variant_position > MAX_VARIANTS:
                    _issue(errors, row, "variants", f"Maximum {MAX_VARIANTS} variants per product are supported.")
                    continue
                values = [data.get(f"Option{i} Value", "") for i in range(1, 4)]
                for i, (name, value) in enumerate(zip(option_names[handle], values, strict=True), 1):
                    current_name = data.get(f"Option{i} Name", "")
                    if current_name and current_name != name:
                        _issue(
                            errors, row, f"Option{i} Name", "Option name differs from the first row for this handle."
                        )
                    if bool(name) != bool(value):
                        _issue(
                            errors,
                            row,
                            f"Option{i} Value",
                            "Each declared option requires a value; values without an option name are invalid.",
                        )
                    _text_limit(value, 64, row, f"Option{i} Value", errors)
                    if name and value:
                        option = next(item for item in product["options"] if item["position"] == i)
                        if value not in option["values"]:
                            option["values"].append(value)
                option_tuple = tuple(value.casefold() for value in values)
                if option_tuple in tuples[handle]:
                    _issue(errors, row, "options", "Duplicate variant option tuple within this product.")
                tuples[handle].add(option_tuple)
                sku, barcode = data.get("Variant SKU", ""), data.get("Variant Barcode", "")
                _text_limit(sku, 64, row, "Variant SKU", errors)
                _text_limit(barcode, 64, row, "Variant Barcode", errors)
                if sku:
                    if sku.casefold() in skus:
                        _issue(
                            errors,
                            row,
                            "Variant SKU",
                            f"Duplicate SKU within CSV (first used on row {skus[sku.casefold()]}).",
                        )
                    else:
                        skus[sku.casefold()] = row
                price = _money(data.get("Variant Price", ""), row, "Variant Price", errors, required=True)
                compare = _money(data.get("Variant Compare At Price", ""), row, "Variant Compare At Price", errors)
                cost = _money(data.get("Cost per item", ""), row, "Cost per item", errors)
                qty = _integer(data.get("Variant Inventory Qty", ""), row, "Variant Inventory Qty", errors)
                gram = _integer(data.get("Variant Grams", ""), row, "Variant Grams", errors)
                unit = data.get("Variant Weight Unit", "") or "g"
                if unit not in {"g", "kg", "oz", "lb"}:
                    _issue(errors, row, "Variant Weight Unit", "Expected g, kg, oz or lb.")
                    unit = "g"
                factor = {
                    "g": Decimal(1),
                    "kg": Decimal(1000),
                    "oz": Decimal("28.349523125"),
                    "lb": Decimal("453.59237"),
                }[unit]
                with localcontext(Context(prec=32, rounding=ROUND_HALF_UP)):
                    weight = Decimal(gram) / factor
                    rounded = weight.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                if rounded > Decimal("99999999.99"):
                    _issue(errors, row, "Variant Grams", "Converted weight exceeds Numeric(10,2) capacity.")
                if rounded != weight:
                    _issue(
                        warnings,
                        row,
                        "Variant Grams",
                        "Display weight rounded to 2 decimals; exact integer grams are retained.",
                    )
                if data.get("Variant Inventory Qty", ""):
                    _issue(
                        warnings,
                        row,
                        "Variant Inventory Qty",
                        "Quantity maps to aggregate stock only; locations and inventory policy are not imported.",
                    )
                title = " / ".join(value for value in values if value) or "Default Title"
                _text_limit(title, 255, row, "variant.title", errors)
                product["variants"].append(
                    {
                        "title": title,
                        "price": price,
                        "compare_at_price": compare,
                        "cost_price": cost,
                        "sku": sku,
                        "barcode": barcode,
                        "qty": qty,
                        "gram": gram,
                        "weight": format(rounded, ".2f"),
                        "weight_unit": unit,
                        "option1": values[0],
                        "option2": values[1],
                        "option3": values[2],
                        "position": variant_position,
                    }
                )
            elif not data.get("Image Src"):
                _issue(errors, row, "row", "Continuation row must contain a variant or an image URL.")
            _add_images(data, product, row, variant_position, errors, warnings)
    except csv.Error:
        _issue(
            errors, result["row_count"] + 2, "csv", "Malformed CSV or field exceeds the standard CSV field size limit."
        )
    for handle, product in groups.items():
        for key in ("tags", "options"):
            # Safe for callers using either default ASCII JSON or ensure_ascii=False.
            if len(json.dumps(product[key]).encode("utf-8")) > MAX_TEXT_BYTES:
                _issue(
                    errors, first_rows[handle], key, f"Serialized JSON exceeds the {MAX_TEXT_BYTES}-byte model limit."
                )
    if not result["row_count"] and not errors:
        _issue(errors, 2, "file", "CSV contains no product rows.")
    errors.sort(key=lambda item: (item["row"], item["field"], item["message"]))
    warnings.sort(key=lambda item: (item["row"], item["field"], item["message"]))
    if not errors:
        result["products"] = list(groups.values())
    return result
