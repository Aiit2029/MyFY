"""接口冒烟测试：登录 → 带 token 访问店铺设置 → 商品保存。

用法：
    cd backend
    .\.venv\Scripts\python.exe -m pytest tests/test_smoke.py -s
"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_login_and_shop_setting():
    # 1. 登录拿 token（seed 账号 admin/admin123）
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    token = r.json()["data"]["access_token"]
    assert token

    # 2. 带 token 访问店铺设置（shop_id=1）
    h = {"access-token": token}
    r = client.get("/apimanager/api/system/basic/get", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200, r.text


def test_product_save():
    # 登录拿 token
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    token = r.json()["data"]["access_token"]
    h = {"access-token": token}

    # 商品整包保存
    payload = {
        "product": {"title": "测试灯具", "spu": "LAMP001", "status": 1, "type": 1},
        "variants": [
            {"sku": "LAMP001-1", "price": "99.00", "qty": 10}
        ],
    }
    r = client.post("/apimanager/api/product/manage/save", params={"shop_id": 1}, json=payload, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["title"] == "测试灯具"
