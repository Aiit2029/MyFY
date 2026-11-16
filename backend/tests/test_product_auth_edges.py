"""Product references and login grant validation cannot cross shops."""

import json
from uuid import uuid4

import pytest
from test_order import _h, _token, client

from app.db.session import SessionLocal
from app.models import ImageMedia, ManagerRole, Product, Shop


@pytest.mark.parametrize("scope", [[1, -1], [1, 0], [1, True], [1, "2"]])
def test_login_rejects_entire_malformed_role_grant(scope):
    with SessionLocal() as db:
        role = db.get(ManagerRole, 1)
        before = role.permissions
        role.permissions = json.dumps({"shop_ids": scope})
        db.commit()
        try:
            token = _token()
            result = client.get("/apimanager/api/product/manage/list", params={"shop_id": 1}, headers=_h(token))
            assert result.status_code == 403
        finally:
            role.permissions = before
            db.commit()


def test_product_save_foreign_product_and_image_rejected():
    token = _token()
    with SessionLocal() as db:
        foreign = Shop(name="isolated-other-" + uuid4().hex)
        db.add(foreign)
        db.flush()
        product = Product(shop_id=foreign.id, title="isolated foreign item")
        image = ImageMedia(shop_id=foreign.id, name="image", path="/private", group_type="product")
        db.add_all([product, image])
        db.commit()
        ids = product.id, image.id
    endpoint = "/apimanager/api/product/manage/save"
    response = client.post(
        endpoint, params={"shop_id": 1}, headers=_h(token), json={"product": {"id": ids[0], "title": "changed"}}
    )
    assert response.status_code == 404
    response = client.post(
        endpoint,
        params={"shop_id": 1},
        headers=_h(token),
        json={"product": {"title": "new"}, "variants": [{"image_id": ids[1]}]},
    )
    assert response.status_code == 404
    with SessionLocal() as db:
        assert db.get(Product, ids[0]).title == "isolated foreign item"
