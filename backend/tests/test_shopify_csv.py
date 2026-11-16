"""Synthetic export fixtures only; parser tests never initialize a database."""

import csv
import hashlib
import io
import json
import socket
from decimal import Inexact, localcontext
from html.parser import HTMLParser
from pathlib import Path

import pytest

from app.services.shopify_csv import MAX_BYTES, parse_shopify_csv


@pytest.fixture(scope="module", autouse=True)
def isolated_database():
    """Override the integration suite's database fixture for this pure unit test."""
    yield


HEADERS = [
    "Handle",
    "Title",
    "Body (HTML)",
    "Vendor",
    "Tags",
    "Status",
    "Option1 Name",
    "Option1 Value",
    "Option2 Name",
    "Option2 Value",
    "Option3 Name",
    "Option3 Value",
    "Variant SKU",
    "Variant Price",
    "Variant Compare At Price",
    "Cost per item",
    "Variant Inventory Qty",
    "Variant Grams",
    "Variant Weight Unit",
    "Variant Barcode",
    "Image Src",
    "Image Position",
    "Image Alt Text",
    "Variant Image",
    "SEO Title",
    "SEO Description",
]
BASE = {"Handle": "linen-shirt", "Title": "Linen Shirt", "Variant Price": "12.30"}
URL = "https://cdn.shopify.com/s/files/1/linen-shirt.jpg"


def export(*rows, headers=HEADERS, bom=False):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=headers, lineterminator="\r\n")
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode("utf-8-sig" if bom else "utf-8")


def errors_for(result, field):
    return [item for item in result["errors"] if item["field"] == field]


def test_minimal_contract_and_digest_are_exact():
    content = export(BASE, headers=["Handle", "Title", "Variant Price"])
    result = parse_shopify_csv(content)
    assert set(result) == {"products", "errors", "warnings", "row_count", "digest"}
    assert result["digest"] == hashlib.sha256(content).hexdigest()
    assert result["row_count"] == 1
    assert result["errors"] == []
    assert result["warnings"] == []
    product = result["products"][0]
    assert set(product) == {
        "handle",
        "title",
        "body_html",
        "vendor",
        "tags",
        "options",
        "meta_title",
        "meta_description",
        "source_status",
        "variants",
        "images",
    }
    assert product["variants"] == [
        {
            "title": "Default Title",
            "price": "12.30",
            "compare_at_price": "0.00",
            "cost_price": "0.00",
            "sku": "",
            "barcode": "",
            "qty": 0,
            "gram": 0,
            "weight": "0.00",
            "weight_unit": "g",
            "option1": "",
            "option2": "",
            "option3": "",
            "position": 1,
        }
    ]
    assert "status" not in product


def test_bom_unicode_multiline_noncontiguous_variants_and_images(monkeypatch):
    def no_network(*args, **kwargs):
        raise AssertionError("parser must not resolve DNS or connect")

    monkeypatch.setattr(socket, "getaddrinfo", no_network)
    monkeypatch.setattr(socket, "socket", no_network)
    first = dict(
        BASE,
        **{
            "Title": "亚麻衬衫, summer",
            "Body (HTML)": "<p>Soft cotton\nSecond line</p>",
            "Vendor": "Maker",
            "Tags": "summer, linen, summer",
            "Status": "active",
            "Option1 Name": "Color",
            "Option1 Value": "Blue",
            "Option2 Name": "Size",
            "Option2 Value": "S",
            "Variant SKU": "LIN-BS",
            "Variant Barcode": "00123456789",
            "Variant Compare At Price": "20",
            "Cost per item": "4.5",
            "Variant Inventory Qty": "7",
            "Variant Grams": "250",
            "Variant Weight Unit": "kg",
            "Image Src": URL,
            "Image Position": "1",
            "Image Alt Text": "Blue shirt",
            "Variant Image": URL,
            "SEO Title": "Linen shirts",
            "SEO Description": "Summer shirts",
        },
    )
    second_product = {"Handle": "hat", "Title": "Hat", "Variant Price": "0", "Variant SKU": "HAT"}
    continuation = {
        "Handle": "linen-shirt",
        "Variant Price": "15.50",
        "Option1 Value": "Red",
        "Option2 Value": "M",
        "Variant SKU": "LIN-RM",
    }
    image = {"Handle": "linen-shirt", "Image Src": URL + "?width=800", "Image Position": "2"}
    content = export(first, second_product, continuation, image, bom=True)
    result = parse_shopify_csv(content)
    assert not result["errors"]
    assert result["row_count"] == 4
    assert [p["handle"] for p in result["products"]] == ["linen-shirt", "hat"]
    product = result["products"][0]
    assert len(product["variants"]) == 2
    assert product["title"] == "亚麻衬衫, summer"
    assert product["tags"] == ["summer", "linen"]
    assert product["options"] == [
        {"name": "Color", "values": ["Blue", "Red"], "position": 1},
        {"name": "Size", "values": ["S", "M"], "position": 2},
    ]
    assert product["variants"][0]["barcode"] == "00123456789"
    assert product["variants"][0]["weight"] == "0.25"
    assert product["variants"][0]["gram"] == 250
    assert product["variants"][0]["cost_price"] == "4.50"
    assert product["variants"][0]["compare_at_price"] == "20.00"
    assert product["variants"][0]["qty"] == 7
    assert product["source_status"] == "active"
    assert product["images"][0] == {"src": URL, "position": 1, "alt": "Blue shirt", "variant_position": None}
    assert product["images"][1]["variant_position"] == 1
    assert product["images"][2]["position"] == 2
    assert {"Status", "Body (HTML)", "Image Src", "Variant Image", "Variant Inventory Qty"} <= {
        item["field"] for item in result["warnings"]
    }
    assert result == parse_shopify_csv(content)
    assert result["digest"] != parse_shopify_csv(content[3:])["digest"]


@pytest.mark.parametrize(
    "content",
    [
        b"",
        b"\xff",
        b'Handle,Title,Variant Price\na,"bad,1',
        b'Handle,Title,Variant Price\na,ba"d,1',
        b'Handle,Title,Variant Price\na,"bad"junk,1',
        b"Handle,Title,Variant Price\na,A,1,extra",
        b"Handle,Title,Variant Price\na,A",
        b"Handle,Title,Variant Price\na,A,1\nb,B",
        b"Handle,Title,Variant Price\n",
    ],
)
def test_malformed_file_fails_closed(content):
    result = parse_shopify_csv(content)
    assert result["errors"]
    assert result["products"] == []
    assert result["digest"] == hashlib.sha256(content).hexdigest()


@pytest.mark.parametrize(
    "headers",
    [
        ["Handle", "Title", "Variant Price", "Variant Price"],
        ["Handle", "Title", "Variant Price", "variant price"],
        ["Handle", "Title", "Variant Price", ""],
        [" Handle", "Title", "Variant Price"],
        ["Handle", "Title", "Variant Price", "Image URL"],
        ["Handle", "Title", "Variant Price", "Option1 Linked To"],
        ["Handle", "Title", "Variant Price", "商品名称"],
        ["URL handle", "Title", "Price"],
        ["Handle", "Title"],
    ],
)
def test_duplicate_localized_and_incompatible_headers_are_rejected(headers):
    content = (",".join(headers) + "\n").encode("utf-8")
    result = parse_shopify_csv(content)
    assert result["errors"]
    assert result["row_count"] == 0
    assert result["products"] == []


@pytest.mark.parametrize(
    "field,value",
    [
        ("Handle", ""),
        ("Handle", "with/slash"),
        ("Handle", "UPPER"),
        ("Handle", "x" * 256),
        ("Title", ""),
        ("Title", "x" * 256),
        ("Vendor", "x" * 65),
        ("Variant SKU", "x" * 65),
        ("Variant Barcode", "x" * 65),
        ("SEO Title", "x" * 256),
        ("SEO Description", "中" * 20001),
        ("Variant Price", ""),
        ("Variant Price", "-1"),
        ("Variant Price", "1.001"),
        ("Variant Price", "1e2"),
        ("Variant Price", "NaN"),
        ("Variant Price", "Infinity"),
        ("Variant Price", "+2"),
        ("Variant Price", "10000000000"),
        ("Variant Price", "1,000"),
        ("Variant Price", "１２"),
        ("Variant Compare At Price", "0.001"),
        ("Cost per item", "-0.01"),
        ("Variant Inventory Qty", "-1"),
        ("Variant Inventory Qty", "1.0"),
        ("Variant Inventory Qty", "2147483648"),
        ("Variant Grams", "-5"),
        ("Variant Grams", "1.5"),
        ("Variant Grams", "100000000"),
        ("Variant Weight Unit", "tons"),
        ("Status", "published"),
        ("Title", "x\x00y"),
        ("Title", "\x1ftrimmed"),
    ],
)
def test_model_limits_and_precision_validation(field, value):
    result = parse_shopify_csv(export(dict(BASE, **{field: value})))
    assert errors_for(result, field)
    assert result["products"] == []


def test_numeric_boundaries_and_weight_rounding():
    result = parse_shopify_csv(
        export(
            dict(
                BASE,
                **{
                    "Variant Price": "9999999999.99",
                    "Variant Grams": "1",
                    "Variant Weight Unit": "kg",
                    "Variant Inventory Qty": "2147483647",
                },
            )
        )
    )
    assert result["errors"] == []
    variant = result["products"][0]["variants"][0]
    assert variant["price"] == "9999999999.99"
    assert variant["weight"] == "0.00" and variant["gram"] == 1
    assert any(w["field"] == "Variant Grams" for w in result["warnings"])


@pytest.mark.parametrize(
    "field,value",
    [
        ("Title", "Another"),
        ("Vendor", "Another"),
        ("Tags", "other"),
        ("Body (HTML)", "<b>Different</b>"),
        ("SEO Title", "different"),
        ("SEO Description", "different"),
        ("Status", "archived"),
    ],
)
def test_conflicting_group_fields_rejected_on_image_continuations(field, value):
    first = dict(
        BASE,
        **{
            "Vendor": "Maker",
            "Tags": "one,two",
            "Body (HTML)": "<p>Original</p>",
            "SEO Title": "Title",
            "SEO Description": "Original",
            "Status": "draft",
        },
    )
    second = {"Handle": BASE["Handle"], "Image Src": URL, field: value}
    result = parse_shopify_csv(export(first, second))
    assert errors_for(result, field)


def test_identical_group_fields_on_image_row_are_allowed_without_extra_variant():
    first = dict(BASE, **{"Vendor": "Maker"})
    second = {"Handle": BASE["Handle"], "Title": BASE["Title"], "Vendor": "Maker", "Image Src": URL}
    result = parse_shopify_csv(export(first, second))
    assert not result["errors"]
    assert len(result["products"][0]["variants"]) == 1


@pytest.mark.parametrize(
    "first_change,second_change,field",
    [
        ({"Option1 Name": "Size", "Option1 Value": "S"}, {"Option1 Value": "S"}, "options"),
        ({"Option1 Name": "Size", "Option1 Value": "S"}, {"Option1 Value": "s"}, "options"),
        (
            {"Option1 Name": "Size", "Option1 Value": "S"},
            {"Option1 Name": "Color", "Option1 Value": "M"},
            "Option1 Name",
        ),
        ({"Option1 Name": "Size", "Option1 Value": "S"}, {}, "Option1 Value"),
        ({}, {"Option1 Value": "M"}, "Option1 Value"),
        ({}, {"Option1 Name": "Size", "Option1 Value": "M"}, "Option1 Name"),
        ({}, {}, "options"),
    ],
)
def test_option_inconsistencies(first_change, second_change, field):
    first = dict(BASE, **first_change)
    second = {"Handle": BASE["Handle"], "Variant Price": "15", **second_change}
    result = parse_shopify_csv(export(first, second))
    assert errors_for(result, field)


@pytest.mark.parametrize(
    "changes,field",
    [
        ({"Option2 Name": "Size", "Option2 Value": "M"}, "options"),
        ({"Option1 Name": "Size", "Option1 Value": "M", "Option2 Name": "size", "Option2 Value": "S"}, "options"),
        ({"Option1 Name": "Size", "Option1 Value": "M" * 65}, "Option1 Value"),
        ({"Option1 Name": "N" * 65, "Option1 Value": "M"}, "Option1 Name"),
        ({"Option1 Value": "M"}, "Option1 Value"),
    ],
)
def test_invalid_option_declarations(changes, field):
    assert errors_for(parse_shopify_csv(export(dict(BASE, **changes))), field)


def test_duplicate_skus_across_noncontiguous_products_case_insensitive():
    rows = [
        dict(BASE, **{"Variant SKU": "same"}),
        {"Handle": "hat", "Title": "Hat", "Variant Price": "1", "Variant SKU": "SAME"},
    ]
    result = parse_shopify_csv(export(*rows))
    assert errors_for(result, "Variant SKU")[0]["row"] == 3
    assert result["products"] == []


@pytest.mark.parametrize(
    "url",
    [
        "http://cdn.shopify.com/a.jpg",
        "javascript:alert(1)",
        "data:image/png;base64,abc",
        "//cdn.shopify.com/a",
        "https://user:pass@cdn.shopify.com/a",
        "https://cdn.shopify.com:444/a",
        "https://localhost/a",
        "https://test.local/a",
        "https://host.internal/a",
        "https://a.home.arpa/a",
        "https://a.onion/a",
        "https://127.0.0.1/a",
        "https://[::1]/a",
        "https://[2606:4700::1111]/a",
        "https://192.168.0.1/a",
        "https://8.8.8.8/a",
        "https://2130706433/a",
        "https://0177.0.0.1/a",
        "https://0x7f000001/a",
        "https://127.0.0.1./a",
        "https://cdn.shopify.com./a",
        "https://cdn.shopify.com/a#fragment",
        "https://cdn.shopify.com\\@127.0.0.1/a",
        "https://cdn.shopify.com /a",
        "https://bad_.com/a",
        "https://例子.com/a",
        "https://example.com/a",
        "https://cdn.shopify.com/" + "a" * 2048,
        "\nhttps://cdn.shopify.com/a",
        "https://cdn.shopify.com/a\t",
    ],
)
def test_image_metadata_url_syntax_policy(url):
    result = parse_shopify_csv(export(dict(BASE, **{"Image Src": url})))
    assert errors_for(result, "Image Src")
    assert result["products"] == []


@pytest.mark.parametrize(
    "changes,field",
    [
        ({"Image Position": "-1"}, "Image Position"),
        ({"Image Alt Text": "Alt"}, "Image Src"),
        ({"Image Src": URL, "Image Position": "0"}, "Image Position"),
        ({"Image Src": URL, "Image Position": "1.5"}, "Image Position"),
        ({"Image Src": URL, "Image Alt Text": "x" * 256}, "Image Alt Text"),
    ],
)
def test_invalid_image_metadata(changes, field):
    assert errors_for(parse_shopify_csv(export(dict(BASE, **changes))), field)


def test_duplicate_image_positions_and_conflicting_image_metadata():
    rows = [
        dict(BASE, **{"Image Src": URL, "Image Position": "1", "Image Alt Text": "Blue"}),
        {"Handle": BASE["Handle"], "Image Src": URL + "?other=1", "Image Position": "1"},
        {"Handle": BASE["Handle"], "Image Src": URL, "Image Position": "2", "Image Alt Text": "Red"},
    ]
    result = parse_shopify_csv(export(*rows))
    assert errors_for(result, "Image Position")
    assert errors_for(result, "Image Src")


class MarkupInspector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.attrs = []

    def handle_starttag(self, tag, attrs):
        self.tags.append(tag)
        self.attrs.extend(attrs)


@pytest.mark.parametrize(
    "body",
    [
        '<p onclick="alert(1)">Hello <b>world</b></p><script>alert(1)</script>',
        '<style>body{display:none}</style><img src="https://bad.com/x" onerror="alert(1)">Visible',
        '<svg><script>alert(1)</script><a href="javascript:alert(1)">link</a></svg>Safe',
        '<a href="https://bad.com/x" style="x">Text</a>',
        '<iframe srcdoc="<script>alert(1)</script>">hidden</iframe>Text',
        '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; "quoted"</p>',
        "<script>alert(1)",
        "<p>Unclosed <b>bold",
        "<!--comment--><p>Normal</p>",
        "<![bad]><script>alert(1)</script>",
        "<![CDATA[<script>alert(1)</script>]]>",
    ],
)
def test_body_is_only_escaped_plain_paragraphs(body):
    result = parse_shopify_csv(export(dict(BASE, **{"Body (HTML)": body})))
    assert result["errors"] == []
    normalized = result["products"][0]["body_html"]
    inspector = MarkupInspector()
    inspector.feed(normalized)
    assert set(inspector.tags) <= {"p"}
    assert inspector.attrs == []
    assert any(w["field"] == "Body (HTML)" for w in result["warnings"])


def test_active_container_contents_are_dropped_not_only_escaped():
    result = parse_shopify_csv(
        export(dict(BASE, **{"Body (HTML)": "<script>UNSAFE</script><style>CSS</style><p>Safe</p>"}))
    )
    assert result["products"][0]["body_html"] == "<p>Safe</p>"


def test_html_escape_inflation_and_json_text_limits():
    body = parse_shopify_csv(export(dict(BASE, **{"Body (HTML)": "&" * 13000})))
    assert errors_for(body, "Body (HTML)")
    tags = parse_shopify_csv(export(dict(BASE, **{"Tags": "中" * 11000})))
    assert errors_for(tags, "tags")
    valid = parse_shopify_csv(export(dict(BASE, **{"Tags": "summer,linen"})))
    assert len(json.dumps(valid["products"][0]["tags"]).encode()) < 60000


def test_nonempty_unsupported_fields_always_warn():
    extra = [
        "Type",
        "Product Category",
        "Variant Taxable",
        "Gift Card",
        "Published",
        "Variant Inventory Policy",
        "Variant Fulfillment Service",
        "Google Shopping / Gender",
        "custom.color (product.metafields.custom.color)",
    ]
    row = dict(BASE, **{header: "value" for header in extra})
    result = parse_shopify_csv(export(row, headers=HEADERS + extra + ["Unfilled"]))
    assert result["errors"] == []
    assert {item["field"] for item in result["warnings"]} == set(extra)
    assert all(set(item) == {"row", "field", "message"} for item in result["warnings"])


def test_product_and_variant_limits():
    products = [{"Handle": f"item-{i}", "Title": "Item", "Variant Price": "1"} for i in range(201)]
    assert errors_for(parse_shopify_csv(export(*products)), "Handle")
    assert len(parse_shopify_csv(export(*products[:200]))["products"]) == 200
    variants = [dict(BASE, **{"Option1 Name": "Size", "Option1 Value": str(i)}) for i in range(101)]
    assert errors_for(parse_shopify_csv(export(*variants)), "variants")
    assert len(parse_shopify_csv(export(*variants[:100]))["products"][0]["variants"]) == 100


def test_row_and_byte_limits():
    image_rows = [{"Handle": BASE["Handle"], "Image Src": URL} for _ in range(1999)]
    allowed = parse_shopify_csv(export(BASE, *image_rows))
    assert not allowed["errors"] and allowed["row_count"] == 2000
    denied = parse_shopify_csv(export(BASE, *image_rows, image_rows[0]))
    assert errors_for(denied, "file") and denied["row_count"] == 2001
    huge = parse_shopify_csv(b"x" * (MAX_BYTES + 1))
    assert huge["row_count"] == 0 and errors_for(huge, "file")


def test_continuations_cannot_hide_missing_variant_prices():
    for row in (
        {"Handle": BASE["Handle"], "Variant SKU": "MISSING", "Image Src": URL},
        {"Handle": BASE["Handle"], "Variant Image": URL},
    ):
        assert errors_for(parse_shopify_csv(export(BASE, row)), "Variant Price")
    image_first = {"Handle": "photo", "Image Src": URL}
    result = parse_shopify_csv(export(image_first))
    assert errors_for(result, "Title") and errors_for(result, "Variant Price")
    assert errors_for(parse_shopify_csv(export(BASE, {"Handle": BASE["Handle"]})), "row")


def test_diagnostics_have_stable_logical_rows_not_multiline_line_numbers():
    first = dict(BASE, **{"Body (HTML)": "<p>Line one\nLine two</p>"})
    second = {"Handle": "hat", "Title": "Hat", "Variant Price": "-1"}
    result = parse_shopify_csv(export(first, second))
    assert errors_for(result, "Variant Price")[0]["row"] == 3
    assert all(
        set(item) == {"row", "field", "message"} and isinstance(item["row"], int)
        for item in result["errors"] + result["warnings"]
    )
    assert result == parse_shopify_csv(export(first, second))


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
def test_malformed_quote_reports_logical_record(newline):
    content = newline.join(["Handle,Title,Variant Price", 'shirt,"one\ntwo",1', 'hat,ba"d,1']).encode()
    result = parse_shopify_csv(content)
    assert errors_for(result, "csv")[0]["row"] == 3


def test_options_json_limit_and_numeric_context_isolation():
    rows = [
        dict(
            BASE,
            **{
                "Option1 Name": "Choice",
                "Option1 Value": str(i) + "中" * 60,
                "Option2 Name": "Color",
                "Option2 Value": str(i) + "色" * 60,
            },
        )
        for i in range(100)
    ]
    assert errors_for(parse_shopify_csv(export(*rows)), "options")
    content = export(dict(BASE, **{"Variant Grams": "250", "Variant Weight Unit": "oz"}))
    expected = parse_shopify_csv(content)
    with localcontext() as context:
        context.prec = 2
        context.traps[Inexact] = True
        assert parse_shopify_csv(content) == expected


def test_documented_synthetic_csv_examples_are_valid():
    documentation = (Path(__file__).parents[1] / "SHOPIFY_IMPORT.md").read_text(encoding="utf-8")
    examples = [part.split("```", 1)[0] for part in documentation.split("```csv\n")[1:]]
    assert len(examples) == 2
    for example in examples:
        result = parse_shopify_csv(example.encode("utf-8"))
        assert result["errors"] == []
        assert len(result["products"]) >= 1


def test_column_limit_blocks_header_amplification():
    headers = ["Handle", "Title", "Variant Price"] + [f"Extra{i}" for i in range(254)]
    result = parse_shopify_csv(export(BASE, headers=headers))
    assert errors_for(result, "headers")
    assert result["row_count"] == 0


def test_non_bytes_is_programmer_error():
    with pytest.raises(TypeError, match="bytes"):
        parse_shopify_csv("not bytes")
