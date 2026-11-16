"""Imported drafts cannot bypass readiness policy through general product save."""

import json
from uuid import uuid4

import pytest
from sqlalchemy import select
from test_order import _h, _token, client
from test_product_import import commit, export_csv, preview

from app.db.session import SessionLocal
from app.models import Product, ProductImportSource


def save(token, payload):
    return client.post(
        "/apimanager/api/product/manage/save", params={"shop_id": 1}, headers=_h(token), json={"product": payload}
    )


@pytest.mark.parametrize("legacy", [False, True])
def test_imported_product_cannot_publish_even_with_forged_policy(legacy):
    token, content = _token(), export_csv()
    plan = preview(content, token)
    response = commit(content, token, plan["confirmation_digest"])
    assert response.status_code == 200, response.text
    ident = response.json()["data"]["products"][0]["product_id"]
    with SessionLocal() as db:
        source = db.scalar(select(ProductImportSource).where(ProductImportSource.product_id == ident))
        manifest = json.loads(source.manifest_json)
        if legacy:
            manifest.pop("import_policy", None)
        else:
            manifest["import_policy"] = {"publication_blocked": False}
        source.manifest_json = json.dumps(manifest)
        db.commit()
    assert save(token, {"id": ident, "status": 1, "title": "must not mutate"}).status_code == 409
    with SessionLocal() as db:
        row = db.get(Product, ident)
        assert row.status == 0 and row.title == "Cotton T-shirt"
    assert save(token, {"id": ident, "status": 0, "title": "safe draft edit"}).status_code == 200
    assert save(token, {"id": ident, "status": 2}).status_code == 200
    assert save(token, {"id": ident, "status": 1}).status_code == 409


@pytest.mark.parametrize("value", [True, "1", 1.0, None, -1, 999])
def test_invalid_status_not_coerced(value):
    token, content = _token(), export_csv()
    ident = commit(content, token, preview(content, token)["confirmation_digest"]).json()["data"]["products"][0][
        "product_id"
    ]
    assert save(token, {"id": ident, "status": value}).status_code == 422
    with SessionLocal() as db:
        assert db.get(Product, ident).status == 0


def test_nonimported_product_existing_behavior_unchanged():
    token = _token()
    with SessionLocal() as db:
        product = Product(shop_id=1, title="Manual-" + uuid4().hex, status=0)
        db.add(product)
        db.commit()
        ident = product.id
    assert save(token, {"id": ident, "status": 1}).status_code == 200
