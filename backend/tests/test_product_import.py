"""Synthetic API imports, isolated DB only; no Shopify/file/network access."""

import csv
import io
import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select
from test_order import _h, _token, client

from app.db.session import SessionLocal, engine
from app.models import Product, ProductImportBatch, ProductImportSource, ProductVariant

PREFIX = "/apimanager/api/product/import/shopify/"


def export_csv(handle=None, sku=None):
    buf = io.StringIO(newline="")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Handle",
            "Title",
            "Body (HTML)",
            "Variant SKU",
            "Variant Price",
            "Variant Inventory Qty",
            "Image Src",
            "Status",
        ]
    )
    writer.writerow(
        [
            handle or "product-" + uuid4().hex,
            "Cotton T-shirt",
            "<p>Safe <b>description</b></p>",
            sku or "sku-" + uuid4().hex,
            "12.34",
            "5",
            "https://cdn.shopify.com/test.jpg",
            "active",
        ]
    )
    return buf.getvalue().encode("utf-8-sig")


def request(action, content, token, **fields):
    shop_id = fields.pop("shop_id", 1)
    data = {"source_store": "demo-shop", "currency": "USD", **fields}
    return client.post(
        PREFIX + action,
        params={"shop_id": shop_id},
        headers=_h(token),
        data=data,
        files={"file": ("products.csv", content, "text/csv")},
    )


def preview(content, token):
    response = request("preview", content, token)
    assert response.status_code == 200, response.text
    result = response.json()["data"]
    assert result["errors"] == [], result
    return result


def commit(content, token, digest):
    return request("commit", content, token, confirmation_digest=digest, accept_warnings="true")


def count_products():
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Product))


def test_preview_create_draft_metadata_and_replay():
    content, token = export_csv(), _token()
    before = count_products()
    plan = preview(content, token)
    assert plan["can_commit"] and plan["warnings"]
    assert count_products() == before
    result = commit(content, token, plan["confirmation_digest"])
    assert result.status_code == 200, result.text
    data = result.json()["data"]
    assert data["created_products"] == data["created_variants"] == 1
    assert data["images_downloaded"] == 0
    with SessionLocal() as db:
        product = db.get(Product, data["products"][0]["product_id"])
        assert product.status == 0
        assert "<b>" not in product.body_html
        variant = db.scalar(select(ProductVariant).where(ProductVariant.product_id == product.id))
        assert str(variant.price) == "12.34" and variant.qty == 5
        source = db.scalar(select(ProductImportSource).where(ProductImportSource.product_id == product.id))
        assert json.loads(source.manifest_json)["images"][0]["src"] == "https://cdn.shopify.com/test.jpg"
    repeated = commit(content, token, plan["confirmation_digest"])
    assert repeated.status_code == 200 and repeated.json()["data"]["replayed"]
    assert count_products() == before + 1
    assert preview(content, token)["already_imported"]


def test_changed_file_hash_warnings_and_currency_fail_closed():
    content, token = export_csv(), _token()
    plan = preview(content, token)
    before = count_products()
    assert request("commit", content, token, confirmation_digest=plan["confirmation_digest"]).status_code == 409
    assert commit(content.replace(b"12.34", b"13.34"), token, plan["confirmation_digest"]).status_code == 409
    assert request("preview", content, token, currency="EUR").status_code == 409
    assert request("preview", content, token, source_store="https://bad-store").status_code == 400
    assert count_products() == before


def test_handle_and_sku_conflicts_never_overwrite():
    handle, sku, token = "product-" + uuid4().hex, "sku-" + uuid4().hex, _token()
    content = export_csv(handle, sku)
    assert commit(content, token, preview(content, token)["confirmation_digest"]).status_code == 200
    before = count_products()
    changed = content.replace(b"12.34", b"10.00")
    conflict = preview(changed, token)
    assert conflict["conflicts"] and not conflict["can_commit"]
    assert commit(changed, token, conflict["confirmation_digest"]).status_code == 409
    same_sku = export_csv(sku=sku)
    conflict = preview(same_sku, token)
    assert conflict["conflicts"]
    assert count_products() == before


def test_invalid_csv_and_size_never_write():
    token, before = _token(), count_products()
    invalid = b"Handle,Title,Variant Price\nx,Title,NaN\n"
    plan = request("preview", invalid, token).json()["data"]
    assert plan["errors"] and not plan["can_commit"]
    assert commit(invalid, token, plan["confirmation_digest"]).status_code == 422
    assert request("preview", b"x" * (2 * 1024 * 1024 + 1), token).status_code == 413
    assert count_products() == before


def test_failure_mid_batch_rolls_back(monkeypatch):
    token, content = _token(), export_csv()
    plan, before = preview(content, token), count_products()

    def fail(mapper, connection, target):
        raise RuntimeError("injected database failure")

    event.listen(ProductImportSource, "before_insert", fail)
    try:
        with pytest.raises(RuntimeError, match="injected"):
            commit(content, token, plan["confirmation_digest"])
    finally:
        event.remove(ProductImportSource, "before_insert", fail)
    assert count_products() == before
    with SessionLocal() as db:
        assert db.get(ProductImportBatch, (1, "demo-shop", plan["digest"])) is None


def test_concurrent_identical_import_mysql():
    if engine.dialect.name != "mysql":
        pytest.skip("MySQL row lock test; SQLite is not a concurrency deployment backend")
    token, content = _token(), export_csv()
    plan, before = preview(content, token), count_products()
    barrier = Barrier(2)

    def run(_):
        barrier.wait(timeout=10)
        response = commit(content, token, plan["confirmation_digest"])
        assert response.status_code == 200, response.text
        return response.json()["data"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, range(2)))
    assert sorted(item["replayed"] for item in results) == [False, True]
    assert count_products() == before + 1
