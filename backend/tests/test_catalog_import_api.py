"""Explicit source-format integration; no real export data committed here."""

from uuid import uuid4

from test_catalog_csv import export, row
from test_order import _token
from test_product_import import request


def test_catalog_v1_explicit_selection_and_confirmed_create():
    content = export(row(Handle="myfy-" + uuid4().hex))
    token = _token()
    conventional = request("preview", content, token)
    assert conventional.status_code == 200
    assert conventional.json()["data"]["errors"]
    adapted = request("preview", content, token, source_format="catalog-v1")
    assert adapted.status_code == 200, adapted.text
    data = adapted.json()["data"]
    assert data["errors"] == [] and data["can_commit"]
    assert data["source_format"] == "catalog-v1"
    wrong_format = request(
        "commit",
        content,
        token,
        confirmation_digest=data["confirmation_digest"],
        source_format="shopify",
        accept_warnings="true",
    )
    assert wrong_format.status_code == 422
    result = request(
        "commit",
        content,
        token,
        confirmation_digest=data["confirmation_digest"],
        source_format="catalog-v1",
        accept_warnings="true",
    )
    assert result.status_code == 200, result.text
    assert result.json()["data"]["created_products"] == 1
    assert result.json()["data"]["source_format"] == "catalog-v1"


def test_unknown_source_format_rejected():
    response = request("preview", export(row()), _token(), source_format="auto")
    assert response.status_code == 400
