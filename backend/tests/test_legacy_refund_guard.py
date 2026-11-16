"""Legacy accounting must remain frozen until explicit reconciliation."""
from decimal import Decimal

from test_order import _callback, _create, _h, _token, client
from test_refund_safety import create_refund, detail, finish

from app.db.session import SessionLocal
from app.models import Order, OrderRefund


def test_legacy_refund_is_frozen():
    token = _token()
    order = _create(token, "100", 1)
    _callback({"order_number": order["order_number"]})
    with SessionLocal() as db:
        row = db.get(Order, order["id"])
        row.refunded_amount = Decimal("20")
        row.payment_status = 3
        number = f"RF-legacy-{order['id']}"
        db.add(OrderRefund(shop_id=1, order_id=row.id, refund_number=number,
                           amount=Decimal("20"), status=1))
        db.commit()
    legacy = {"refund_number": number, "amount": "20"}
    assert finish(legacy, 2).status_code == 409
    assert finish(legacy, 3).status_code == 409
    assert create_refund(order, token, "10").status_code == 409
    assert detail(order, token)["refunded_amount"] == "20.00"


def test_direct_paid_is_rejected():
    token = _token()
    order = _create(token, "10", 1)
    response = client.post('/apimanager/api/order/service/update-payment-status',
                           params={'shop_id': 1}, headers=_h(token),
                           json={'order_id': order['id'], 'payment_status': 2})
    assert response.status_code == 400
    assert detail(order, token)['paid_amount'] == '0.00'


def test_empty_scope_denies_order_access():
    from app.core.security import create_access_token, persist_access_token

    token = create_access_token(1, [])
    with SessionLocal() as db:
        persist_access_token(db, 1, token)
    response = client.get('/apimanager/api/order/service/get-order-list',
                          params={'shop_id': 1}, headers=_h(token))
    assert response.status_code == 403
