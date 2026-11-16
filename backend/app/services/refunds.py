"""Refund accounting shared by authenticated administration and signed demo callbacks."""
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.models import Order, OrderRefund
from app.services.order_state import (
    PAYMENT_PARTIALLY_REFUNDED,
    PAYMENT_REFUNDED,
    REFUND_FAILED,
    REFUND_PROCESSING,
    REFUND_SUCCEEDED,
)


def money(value, *, positive=True) -> Decimal:
    try:
        if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
            raise ValueError
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0 or amount > Decimal("9999999999.99"):
            raise ValueError
        if (positive and amount == 0) or amount != amount.quantize(Decimal("0.01")):
            raise ValueError
        return amount.quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        raise HTTPException(400, "金额必须是有限、范围内的两位小数（退款须大于零）") from None


def refund_row(refund):
    return {"refund_id": refund.id, "refund_number": refund.refund_number,
            "order_id": refund.order_id, "amount": str(refund.amount),
            "status": refund.status, "gateway_refund_id": refund.gateway_refund_id}


def require_reconciled_order(db: Session, order_id: int):
    """Legacy refunds were counted at creation; never guess their financial outcome."""
    from app.services.reconciliation import RefundReconciliationReceipt, _amount, _ledger, receipt_matches

    rows = list(db.scalars(select(OrderRefund).where(OrderRefund.order_id == order_id)
                          .order_by(OrderRefund.id).with_for_update()
                          .execution_options(populate_existing=True)))
    has_legacy = any(not row.refund_number.startswith("V2-REFUND-") for row in rows)
    # Old databases must remain safely frozen until the explicit migration runs.
    receipt = None
    if inspect(db.connection()).has_table(RefundReconciliationReceipt.__tablename__):
        receipt = db.scalar(select(RefundReconciliationReceipt)
                            .where(RefundReconciliationReceipt.order_id == order_id)
                            .with_for_update().execution_options(populate_existing=True))
        order = db.get(Order, order_id)
        if receipt is not None and order is not None and receipt_matches(receipt, order, rows):
            if _ledger(order, rows) != _amount(order.refunded_amount):
                raise HTTPException(409, "已对账订单退款总额与流水不一致；禁止自动处理")
            return
    if not has_legacy and receipt is None:
        return
    raise HTTPException(409, "订单含未核对或已变更的旧版退款，须先人工对账；禁止自动处理")


def finish_refund(db: Session, shop_id: int, number: str, target: int,
                  amount, gateway_id=None):
    if type(target) is not int or target not in (REFUND_SUCCEEDED, REFUND_FAILED):
        raise HTTPException(400, "退款终态只能是 2(success) 或 3(failed)")
    amount = money(amount)
    if gateway_id is not None and (not isinstance(gateway_id, str) or not gateway_id or len(gateway_id) > 128):
        raise HTTPException(400, "无效渠道退款编号")
    # Locate only; all mutating paths lock the order first, then refund rows.
    oid = db.scalar(select(OrderRefund.order_id).where(
        OrderRefund.shop_id == shop_id, OrderRefund.refund_number == number))
    order = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id).with_for_update())
    if order is None:
        raise HTTPException(404, "退款单不存在")
    require_reconciled_order(db, order.id)
    refund = db.scalar(select(OrderRefund).where(
        OrderRefund.shop_id == shop_id, OrderRefund.refund_number == number
    ).with_for_update().execution_options(populate_existing=True))
    if refund.amount != amount:
        raise HTTPException(409, "退款金额冲突")
    if refund.status != REFUND_PROCESSING:
        if refund.status != target or refund.gateway_refund_id != gateway_id:
            raise HTTPException(409, "退款终态或渠道编号冲突")
        return refund_row(refund)
    if target == REFUND_SUCCEEDED:
        total = order.refunded_amount + refund.amount
        if total > order.paid_amount:
            raise HTTPException(409, "退款累计超出实付金额")
        order.refunded_amount = total
        order.payment_status = PAYMENT_REFUNDED if total == order.paid_amount else PAYMENT_PARTIALLY_REFUNDED
    refund.status = target
    refund.gateway_refund_id = gateway_id
    db.commit()
    db.refresh(refund)
    return refund_row(refund)
