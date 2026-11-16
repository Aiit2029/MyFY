"""Opt-in real CSV check; paths come from caller, DB always conftest-isolated."""

import csv
import io
import json
import os
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from test_order import _h, _token, client

from app.db.session import SessionLocal
from app.models import Product, ProductImportSource, ProductVariant


def test_opt_in_shopify_attachment_import():
    path = os.environ.get("MYFY_VERIFY_SHOPIFY_CSV")
    if not path:
        pytest.skip("Optional real-file verification; set explicit CSV path")
    content = Path(path).read_bytes()
    reader = csv.reader(io.StringIO(content.decode("utf-8-sig"), newline=""), strict=True)
    source_headers = next(reader)
    source_rows = {row: cells for row, cells in enumerate((cells for cells in reader if cells), start=2)}
    token = _token()
    fields = {"source_store": "attachment-" + uuid4().hex, "currency": "USD", "source_format": "shopify"}

    def send(action, data):
        return client.post(
            "/apimanager/api/product/import/shopify/" + action,
            params={"shop_id": 1},
            headers=_h(token),
            data=data,
            files={"file": ("attachment.csv", content, "text/csv")},
        )

    preview = send("preview", fields)
    assert preview.status_code == 200, preview.text
    plan = preview.json()["data"]
    assert plan["errors"] == [] and plan["can_commit"], plan["errors"]
    fields.update(confirmation_digest=plan["confirmation_digest"], accept_warnings="true")
    result = send("commit", fields)
    assert result.status_code == 200, result.text
    result = result.json()["data"]
    assert result["created_products"] == len(plan["products"])
    assert result["created_variants"] == sum(len(p["variants"]) for p in plan["products"])
    assert result["policy"] == plan["policy"]
    assert result["policy"]["publication_blocked"] is True
    assert result["policy"]["hard_blocks"] == []
    assert "source_currency_unverifiable" in result["policy"]["review_fields"]
    assert "source_snapshots" not in plan
    ids = [item["product_id"] for item in result["products"]]
    observed_rows = {}
    with SessionLocal() as db:
        assert db.scalar(
            select(func.count()).select_from(Product).where(Product.id.in_(ids), Product.status == 0)
        ) == len(ids)
        assert (
            db.scalar(select(func.count()).select_from(ProductVariant).where(ProductVariant.product_id.in_(ids)))
            == result["created_variants"]
        )
        assert db.scalar(
            select(func.count()).select_from(ProductImportSource).where(ProductImportSource.product_id.in_(ids))
        ) == len(ids)
        for source in db.scalars(select(ProductImportSource).where(ProductImportSource.product_id.in_(ids))):
            manifest = json.loads(source.manifest_json)
            assert manifest["import_policy"] == plan["policy"]
            snapshot = manifest["source_snapshot"]
            assert snapshot["file_digest"] == plan["digest"]
            assert snapshot["headers"] == source_headers
            for entry in snapshot["rows"]:
                assert entry["row"] not in observed_rows
                assert entry["cells"] == source_rows[entry["row"]]
                observed_rows[entry["row"]] = entry["cells"]
            actual_variants = list(
                db.scalars(
                    select(ProductVariant)
                    .where(ProductVariant.product_id == source.product_id)
                    .order_by(ProductVariant.position)
                )
            )
            assert len(actual_variants) == len(manifest["variants"])
            for actual, original in zip(actual_variants, manifest["variants"], strict=True):
                assert actual.sku == original["sku"] and actual.qty == original["qty"]
                assert str(actual.price) == original["price"]
    assert observed_rows == source_rows
    denied_publish = client.post(
        "/apimanager/api/product/manage/save",
        params={"shop_id": 1},
        headers=_h(token),
        json={"product": {"id": ids[0], "status": 1}},
    )
    assert denied_publish.status_code == 409
    again = send("commit", fields)
    assert again.status_code == 200 and again.json()["data"]["replayed"] is True
    print(
        f"Verified attachment digest={plan['digest']} products={len(ids)} variants={result['created_variants']} "
        f"warnings={len(plan['warnings'])}; currency USD is test-only, not a source currency determination"
    )
