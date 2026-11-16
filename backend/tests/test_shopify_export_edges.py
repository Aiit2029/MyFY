"""Reproductions of real-export patterns, without storing user product data."""

import pytest
from test_shopify_csv import BASE, export

from app.services.shopify_csv import parse_shopify_csv


@pytest.fixture(scope="session", autouse=True)
def isolated_database():
    yield  # Pure parser test; no database initialization.


def test_large_source_html_sanitizes_without_truncation():
    source = "<style>" + "x" * 95000 + "</style><p>Visible full description</p>"
    parsed = parse_shopify_csv(export(dict(BASE, **{"Body (HTML)": source})))
    assert parsed["errors"] == []
    assert parsed["products"][0]["body_html"] == "<p>Visible full description</p>"
    assert any("Large source HTML" in w["message"] for w in parsed["warnings"])


def test_large_visible_description_remains_blocked():
    parsed = parse_shopify_csv(export(dict(BASE, **{"Body (HTML)": "<p>" + "x" * 60001 + "</p>"})))
    assert parsed["products"] == []
    assert any(e["field"] == "Body (HTML)" for e in parsed["errors"])


def test_orphan_position_variant_warns_without_inventing_images():
    parsed = parse_shopify_csv(export(dict(BASE, **{"Image Position": "20"})))
    assert parsed["errors"] == []
    assert parsed["products"][0]["images"] == []
    assert any("Orphan image position" in w["message"] for w in parsed["warnings"])


def test_orphan_alt_or_nonvariant_row_still_rejected():
    alt = parse_shopify_csv(export(dict(BASE, **{"Image Position": "20", "Image Alt Text": "unknown image"})))
    assert alt["errors"] and not alt["products"]
    continuation = parse_shopify_csv(export(BASE, {"Handle": BASE["Handle"], "Image Position": "20"}))
    assert continuation["errors"] and not continuation["products"]
