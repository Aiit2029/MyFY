"""页面 / 重定向 / 系统配置 的写接口冒烟测试。"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _token() -> str:
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    return r.json()["data"]["access_token"]


def test_page_save():
    h = {"access-token": _token()}
    r = client.post("/apimanager/api/shop/page/save", params={"shop_id": 1},
                    json={"handle": "about", "title": "关于我们", "body_html": "<p>hi</p>"}, headers=h)
    assert r.status_code == 200, r.text


def test_redirect_save():
    h = {"access-token": _token()}
    r = client.post("/apimanager/api/shop/redirect/save", params={"shop_id": 1},
                    json={"redirect_type": "301", "from_path": "/old", "to_path": "/new"}, headers=h)
    assert r.status_code == 200, r.text


def test_system_dicts():
    h = {"access-token": _token()}
    for path in ("/apimanager/api/system/payment/list", "/apimanager/api/system/shipping/list",
                 "/apimanager/api/system/tax/get-custom-list", "/apimanager/api/system/search/get"):
        r = client.get(path, params={"shop_id": 1}, headers=h)
        assert r.status_code == 200, path
