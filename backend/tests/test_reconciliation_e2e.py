"""Reconciliation must unlock real refund endpoints without double accounting."""
from decimal import Decimal

from sqlalchemy import select
from test_order import _callback, _create, _token
from test_refund_safety import create_refund, detail, finish

from app.db.session import SessionLocal
from app.models import Order, OrderRefund, RefundReconciliationReceipt
from app.services.reconciliation import reconcile_legacy_refunds, reconciliation_snapshot


def test_explicit_processing_repair_then_normal_refund_endpoints():
    token = _token()
    order = _create(token, "100", 1)
    assert _callback({"order_number": order["order_number"]}).status_code == 200
    with SessionLocal() as db:
        row = db.get(Order, order["id"])
        row.refunded_amount = Decimal("20.00")  # Historical creation prematurely counted this amount.
        row.payment_status = 3
        legacy = OrderRefund(shop_id=1, order_id=row.id, refund_number=f"RF-e2e-{row.id}",
                             amount=Decimal("20.00"), status=1)
        db.add(legacy)
        db.commit()
        plan = dict(order_id=row.id, shop_id=1, expected_state=reconciliation_snapshot(row, [legacy]),
                    legacy_outcomes=[dict(id=legacy.id, refund_number=legacy.refund_number, amount="20.00",
                                          status=2, evidence_reference="isolated-provider-proof")],
                    operator="isolated-test-operator", evidence_reference="isolated-case")
    assert create_refund(order, token, "80").status_code == 409
    with SessionLocal() as db:
        receipt = reconcile_legacy_refunds(db, **plan)
        plan_hash = receipt.plan_hash
        db.commit()
    assert detail(order, token)["refunded_amount"] == "20.00"
    response = create_refund(order, token, "80")
    assert response.status_code == 200, response.text
    new_refund = response.json()["data"]
    assert finish(new_refund).status_code == 200
    assert finish(new_refund).status_code == 200
    assert detail(order, token)["refunded_amount"] == "100.00"
    with SessionLocal() as db:
        assert reconcile_legacy_refunds(db, **plan).plan_hash == plan_hash
        assert len(db.scalars(select(RefundReconciliationReceipt).where(
            RefundReconciliationReceipt.order_id == order["id"])).all()) == 1
        db.commit()
