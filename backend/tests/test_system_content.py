"""系统配置持久化 + 内容删除 冒烟测试。"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _token() -> str:
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["data"]["access_token"]


def _h(token: str) -> dict:
    return {"access-token": token}


def test_payment_persist():
    token = _token()
    h = _h(token)
    # 保存支付配置
    r = client.post("/apimanager/api/system/payment/save", params={"shop_id": 1},
                    json={"list": [{"key": "paypal", "enabled": True}]}, headers=h)
    assert r.status_code == 200, r.text
    # 读回
    r = client.get("/apimanager/api/system/payment/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert any(x.get("key") == "paypal" and x.get("enabled") for x in data)


def test_shipping_persist():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/system/shipping/save", params={"shop_id": 1},
                    json={"list": [{"name": "标准配送", "price": "5.00"}]}, headers=h)
    assert r.status_code == 200, r.text
    r = client.get("/apimanager/api/system/shipping/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200
    assert len(r.json()["data"]) == 1


def test_page_delete():
    token = _token()
    h = _h(token)
    # 先建
    r = client.post("/apimanager/api/shop/page/save", params={"shop_id": 1},
                    json={"handle": "todelete", "title": "待删"}, headers=h)
    assert r.status_code == 200, r.text
    pid = r.json()["data"]["id"]
    # 删
    r = client.post("/apimanager/api/shop/page/delete", params={"shop_id": 1},
                    json={"ids": [pid]}, headers=h)
    assert r.status_code == 200, r.text


def test_redirect_roundtrip():
    token = _token()
    h = _h(token)
    r = client.post("/apimanager/api/shop/redirect/save", params={"shop_id": 1},
                    json={"redirect_type": "301", "from_path": "/a", "to_path": "/b"}, headers=h)
    assert r.status_code == 200, r.text
    rid = r.json()["data"]["id"]
    r = client.get("/apimanager/api/shop/redirect/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200
    assert any(x["id"] == rid for x in r.json()["data"])
    r = client.post("/apimanager/api/shop/redirect/delete", params={"shop_id": 1},
                    json={"ids": [rid]}, headers=h)
    assert r.status_code == 200
