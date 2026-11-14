"""扩展冒烟测试：客户/优惠券/订单/菜单/主题/集合等新增端点。"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _token() -> str:
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["data"]["access_token"]


def _h(token: str) -> dict:
    return {"access-token": token}


def test_customer_roundtrip():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/customer/manage/create", params={"shop_id": 1},
                    json={"first_name": "liu", "last_name": "yi", "email": "liu@example.com", "phone": "+65 1"},
                    headers=h)
    assert r.status_code == 200, r.text
    cid = r.json()["data"]["id"]
    r = client.get("/apimanager/api/customer/manage/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200


def test_coupon_create_list():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/coupon/manage/create", params={"shop_id": 1},
                    json={"title": "测试券", "code": "TEST10", "value": 10, "value_type": 2}, headers=h)
    assert r.status_code == 200, r.text
    r = client.get("/apimanager/api/coupon/manage/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200


def test_collection_create():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/product/collection/create", params={"shop_id": 1},
                    json={"handle": "table-lamp", "title": "Table Lamp"}, headers=h)
    assert r.status_code == 200, r.text


def test_menu_save():
    token = _token()
    h = _h(token)
    payload = {
        "menu_name": "导航菜单",
        "menu_items": [
            {"name": "首页", "url_type": 1, "url_value": "/", "object_id": 0, "level": 1},
            {"name": "集合", "url_type": 0, "level": 1, "child": [
                {"name": "Table Lamp", "url_type": 2, "url_value": "/collections/table-lamp", "object_id": 1}
            ]},
        ],
    }
    r = client.post("/apimanager/api/shop/menu/save", params={"shop_id": 1}, json=payload, headers=h)
    assert r.status_code == 200, r.text


def test_theme_add():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/theme/manage/shop-add-theme", params={"shop_id": 1},
                    json={"theme_identity": "new_default_theme"}, headers=h)
    assert r.status_code == 200, r.text
