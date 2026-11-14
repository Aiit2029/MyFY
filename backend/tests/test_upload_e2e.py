"""真实文件上传 → 商品+变体+图片关联 的端到端测试。"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _token() -> str:
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["data"]["access_token"]


def test_upload_then_product():
    token = _token()
    h = {"access-token": token}

    # 1. 上传真实 PNG
    with open("tests/_sample.png", "rb") as f:
        r = client.post(
            "/apimanager/api/base/image/upload-image",
            params={"shop_id": 1},
            files={"file": ("sample.png", f, "image/png")},
            headers=h,
        )
    assert r.status_code == 200, r.text
    path = r.json()["data"]["imagePaths"][0]["path"]
    assert path, "上传应返回图片路径"

    # 2. 图片列表能查到
    r = client.get("/apimanager/api/base/image/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["data"]["list"], "图片列表应有记录"

    # 3. 商品整包保存（带变体，图片关联暂存 image_id 引用）
    payload = {
        "product": {"title": "端到端测试灯具", "spu": "E2E001", "status": 1, "type": 1},
        "variants": [{"sku": "E2E001-1", "price": "129.00", "qty": 5}],
        "images": [{"src": path, "position": 0}],
    }
    r = client.post("/apimanager/api/product/manage/save", params={"shop_id": 1}, json=payload, headers=h)
    assert r.status_code == 200, r.text
    product_id = r.json()["data"]["id"]
    assert product_id

    # 4. 商品列表能查到
    r = client.get("/apimanager/api/product/manage/list", params={"shop_id": 1}, headers=h)
    assert r.status_code == 200
    assert any(p["id"] == product_id for p in r.json()["data"]["list"])
