"""Cell-level source evidence is retained inert, without silent semantic loss."""

import hashlib

import pytest
from test_catalog_csv import CATALOG_V1_HEADERS, export, row
from test_shopify_csv import BASE
from test_shopify_csv import export as shopify_export

from app.services.import_provenance import capture_source_snapshots
from app.services.shopify_csv import MAX_BYTES


@pytest.fixture(scope="module", autouse=True)
def isolated_database():
    yield


def test_unknown_and_unsafe_html_cells_preserved_without_execution():
    raw_html = "<script>bad()</script><p> original </p>"
    headers = ["Handle", "Title", "Variant Price", "Body (HTML)", "Variant Fulfillment Service"]
    content = shopify_export(
        {**BASE, "Body (HTML)": raw_html, "Variant Fulfillment Service": "external-provider"}, headers=headers, bom=True
    )
    result = capture_source_snapshots(content, "shopify")[BASE["Handle"]]
    assert result["headers"] == headers
    assert result["file_digest"] == hashlib.sha256(content).hexdigest()
    assert result["rows"][0] == {
        "row": 2,
        "cells": [BASE["Handle"], BASE["Title"], BASE["Variant Price"], raw_html, "external-provider"],
    }
    assert capture_source_snapshots(content, "shopify")[BASE["Handle"]] == result


def test_noncontiguous_rows_keep_lineage_and_original_whitespace():
    a = {**BASE, "Title": "  Original  "}
    b = {**BASE, "Handle": "other-product"}
    continuation = {"Handle": BASE["Handle"], "Image Src": "https://cdn.shopify.com/example.png"}
    content = shopify_export(a, b, continuation)
    result = capture_source_snapshots(content, "shopify")
    assert [r["row"] for r in result[BASE["Handle"]]["rows"]] == [2, 4]
    assert result[BASE["Handle"]]["rows"][0]["cells"][1] == "  Original  "


def test_catalog_v1_exact_extra_cell_and_explanation_preserved():
    first = row()
    second = row(**{key: "" for key in CATALOG_V1_HEADERS})
    for key, value in {
        "id": "10",
        "Handle": "shirt",
        "Image Src": "https://cdn.shopify.com/a.png",
        "Image Position": "1",
    }.items():
        second[CATALOG_V1_HEADERS.index(key)] = value
    second.append("")
    content = export(first, second)
    result = capture_source_snapshots(content, "catalog-v1")["shirt"]
    assert result["rows"] == [{"row": 3, "cells": first}, {"row": 4, "cells": second}]
    assert len(result["explanation_row"]) == 39 and len(result["rows"][1]["cells"]) == 40


def test_catalog_v1_known_id_continuation_keeps_blank_handle_in_source():
    continuation = row(**{key: "" for key in CATALOG_V1_HEADERS})
    continuation[0] = "10"
    continuation[CATALOG_V1_HEADERS.index("Image Src")] = "https://cdn.shopify.com/a.png"
    content = export(row(), continuation)
    result = capture_source_snapshots(content, "catalog-v1")["shirt"]
    assert result["rows"][1]["cells"][1] == ""


@pytest.mark.parametrize(
    "content,fmt",
    [
        (b"", "shopify"),
        (b"bad", "auto"),
        (b"Handle,Handle\na,a\n", "shopify"),
        (b"Handle,Title\na,x,y\n", "shopify"),
        (b"Handle,Title\n,x\n", "shopify"),
        (b"Handle,Title\nA,x\n", "shopify"),
        (b'Handle,Title\na,"unclosed', "shopify"),
        (b"Handle,Title\na,b\n", "catalog-v1"),
        (b"x" * (MAX_BYTES + 1), "shopify"),
    ],
)
def test_snapshot_invalid_structure_fails_closed(content, fmt):
    with pytest.raises(ValueError):
        capture_source_snapshots(content, fmt)
