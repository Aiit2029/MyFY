"""订单双维度状态机 + 退款单 + 支付回调 冒烟测试。"""
import hashlib
import hmac
import json

from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services.order_state import (
    FULFILLMENT_FULFILLED,
    FULFILLMENT_PARTIAL,
    FULFILLMENT_UNFULFILLED,
    PAYMENT_CANCELLED,
    PAYMENT_PAID,
    PAYMENT_PARTIALLY_REFUNDED,
    PAYMENT_PENDING,
    PAYMENT_REFUNDED,
)

client = TestClient(app)


def _callback(payload, path="/payment/callback"):
    body = json.dumps(payload).encode()
    signature = hmac.new(settings.payment_webhook_secret.encode(), body, hashlib.sha256).hexdigest()
    return client.post("/apimanager/api" + path, content=body,
                       headers={"content-type": "application/json", "x-payment-signature": signature})


def _finish(data):
    return _callback({"shop_id": 1, "refund_number": data["refund_number"],
                      "amount": data["amount"], "status": 2}, "/payment/refund/callback")


def _token() -> str:
    r = client.post("/apimanager/api/account/login", json={"username": "admin", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["data"]["access_token"]


def _h(token: str) -> dict:
    return {"access-token": token}


def _create(token: str, price: str = "99.00", qty: int = 2) -> dict:
    r = client.post("/apimanager/api/order/service/create", params={"shop_id": 1},
                    json={"items": [{"name": "灯具", "price": price, "qty": qty}]}, headers=_h(token))
    assert r.status_code == 200, r.text
    return r.json()["data"]


def test_payment_lifecycle():
    token = _token()
    o = _create(token)  # total = 198.00
    onum = o["order_number"]
    assert o["payment_status"] == PAYMENT_PENDING
    assert o["fulfillment_status"] == FULFILLMENT_UNFULFILLED
    assert o["total_amount"] == "198.00"

    # 支付回调 → 已付款
    r = _callback({"order_number": onum, "paid": True, "amount": 198.00})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["payment_status"] == PAYMENT_PAID
    assert r.json()["data"]["paid_amount"] == "198.00"


def test_fulfillment_lifecycle():
    token = _token()
    o = _create(token)
    onum = o["order_number"]
    _callback({"order_number": onum, "paid": True})

    # 部分履约
    r = client.post("/apimanager/api/order/service/update-fulfillment-status", params={"shop_id": 1},
                    json={"order_id": o["id"], "fulfillment_status": FULFILLMENT_PARTIAL}, headers=_h(token))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["fulfillment_status"] == FULFILLMENT_PARTIAL

    # 已履约
    r = client.post("/apimanager/api/order/service/update-fulfillment-status", params={"shop_id": 1},
                    json={"order_id": o["id"], "fulfillment_status": FULFILLMENT_FULFILLED}, headers=_h(token))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["fulfillment_status"] == FULFILLMENT_FULFILLED


def test_partial_refund():
    token = _token()
    o = _create(token)  # total 198.00
    onum = o["order_number"]
    _callback({"order_number": onum, "paid": True})

    # 部分退款 100
    r = client.post("/apimanager/api/order/refund/create", params={"shop_id": 1},
                    json={"order_id": o["id"], "amount": 100, "reason": "部分退款"}, headers=_h(token))
    assert r.status_code == 200, r.text
    assert _finish(r.json()["data"]).status_code == 200
    # 成功后才累计
    r = client.post("/apimanager/api/order/service/detail", params={"shop_id": 1},
                    json={"id": o["id"]}, headers=_h(token))
    data = r.json()["data"]
    assert data["payment_status"] == PAYMENT_PARTIALLY_REFUNDED
    assert data["refunded_amount"] == "100.00"


def test_full_refund():
    token = _token()
    o = _create(token, price="50.00", qty=1)  # total 50
    onum = o["order_number"]
    _callback({"order_number": onum, "paid": True})
    r = client.post("/apimanager/api/order/refund/create", params={"shop_id": 1},
                    json={"order_id": o["id"], "amount": 50}, headers=_h(token))
    assert r.status_code == 200, r.text
    assert _finish(r.json()["data"]).status_code == 200
    r = client.post("/apimanager/api/order/service/detail", params={"shop_id": 1},
                    json={"id": o["id"]}, headers=_h(token))
    assert r.json()["data"]["payment_status"] == PAYMENT_REFUNDED


def test_refund_over_limit_rejected():
    token = _token()
    o = _create(token, price="10.00", qty=1)  # total 10
    onum = o["order_number"]
    _callback({"order_number": onum, "paid": True})
    r = client.post("/apimanager/api/order/refund/create", params={"shop_id": 1},
                    json={"order_id": o["id"], "amount": 20}, headers=_h(token))
    assert r.status_code == 400, r.text
    assert "超出" in r.json()["detail"]


def test_cancel_pending():
    token = _token()
    o = _create(token)
    r = client.post("/apimanager/api/order/service/update-payment-status", params={"shop_id": 1},
                    json={"order_id": o["id"], "payment_status": PAYMENT_CANCELLED}, headers=_h(token))
    assert r.status_code == 200
    assert r.json()["data"]["payment_status"] == PAYMENT_CANCELLED


def test_idempotent_callback():
    token = _token()
    o = _create(token)
    onum = o["order_number"]
    # 第一次支付回调
    _callback({"order_number": onum, "paid": True, "amount": 198.00})
    # 重复回调（幂等，不应重复加钱或报错）
    r = _callback({"order_number": onum, "paid": True, "amount": 198.00})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["paid_amount"] == "198.00"
