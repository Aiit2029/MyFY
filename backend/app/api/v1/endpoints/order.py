"""订单接口（双维度状态机 + 退款单 + 支付回调）。"""
import hashlib
import hmac
import json
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.models import Order, OrderRefund
from app.schemas.common import ok, paginated
from app.services.numbering import next_number
from app.services.order_state import (
    FULFILLMENT_UNFULFILLED,
    PAYMENT_CANCELLED,
    PAYMENT_PAID,
    PAYMENT_PARTIALLY_REFUNDED,
    PAYMENT_PENDING,
    PAYMENT_REFUNDED,
    REFUND_PROCESSING,
    derive_status,
    fulfillment_transition_error,
    payment_transition_error,
)
from app.services.refunds import finish_refund, money, refund_row, require_reconciled_order

router = APIRouter()

def _authorize(account, shop_id):
    require_shop_access(account, shop_id)


async def _verify(request, signature):
    secret = settings.payment_webhook_secret
    if not secret or secret == "CHANGE_ME_WEBHOOK_SECRET":
        raise HTTPException(503, "演示回调密钥未配置")
    expected = hmac.new(secret.encode(), await request.body(), hashlib.sha256).hexdigest()
    if not signature or not hmac.compare_digest(expected, signature):
        raise HTTPException(401, "回调签名校验失败")


def _row(o: Order) -> dict:
    return {
        "id": o.id,
        "customer_id": o.customer_id,
        "order_number": o.order_number,
        "status": derive_status(o.payment_status, o.fulfillment_status),
        "payment_status": o.payment_status,
        "fulfillment_status": o.fulfillment_status,
        "currency": o.currency,
        "total_amount": str(o.total_amount),
        "paid_amount": str(o.paid_amount),
        "refunded_amount": str(o.refunded_amount),
    }


@router.get("/order/service/get-order-list")
def order_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    status: int | None = None,
    payment_status: int | None = None,
    fulfillment_status: int | None = None,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    q = select(Order).where(Order.shop_id == shop_id)
    if status is not None:
        # 按派生状态过滤需在内存做（简化）
        pass
    if payment_status is not None:
        q = q.where(Order.payment_status == payment_status)
    if fulfillment_status is not None:
        q = q.where(Order.fulfillment_status == fulfillment_status)
    all_rows = db.scalars(q).all()
    if status is not None:
        all_rows = [o for o in all_rows if derive_status(o.payment_status, o.fulfillment_status) == status]
    total = len(all_rows)
    start = (pageNum - 1) * pageSize
    items = all_rows[start:start + pageSize]
    return ok(paginated([_row(o) for o in items], total, pageSize))


@router.get("/order/service/get-pending-order-list")
def pending_orders(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    items = db.scalars(select(Order).where(Order.shop_id == shop_id, Order.payment_status == PAYMENT_PENDING)).all()
    return ok([_row(o) for o in items])


@router.post("/order/service/create")
def order_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    items = payload.get("items", [])
    if not isinstance(items, list):
        raise HTTPException(400, "items 必须是数组")
    total = Decimal("0.00")
    for item in items:
        if not isinstance(item, dict) or type(item.get("qty", 1)) is not int or item.get("qty", 1) <= 0:
            raise HTTPException(400, "商品数量必须是正整数")
        total += money(item.get("price", 0), positive=False) * item.get("qty", 1)
    total = money(total, positive=False)
    order = Order(
        shop_id=shop_id,
        customer_id=payload.get("customer_id"),
        order_number=next_number(db, "ORDER"),
        payment_status=PAYMENT_PENDING,
        fulfillment_status=FULFILLMENT_UNFULFILLED,
        currency=payload.get("currency", "USD"),
        total_amount=total,
        paid_amount=0,
        refunded_amount=0,
        items=json.dumps(items, ensure_ascii=False) if items else None,
        billing_address=json.dumps(payload["billing_address"], ensure_ascii=False)
        if payload.get("billing_address") else None,
        shipping_address=json.dumps(payload["shipping_address"], ensure_ascii=False)
        if payload.get("shipping_address") else None,
        shipping_method=payload.get("shipping_method"),
        payment_method=payload.get("payment_method"),
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return ok(_row(order))


@router.post("/order/service/detail")
def order_detail(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    oid = payload.get("id") or payload.get("order_id")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id).with_for_update())
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    data = _row(o)
    data["items"] = json.loads(o.items) if o.items else []
    data["shipping_address"] = json.loads(o.shipping_address) if o.shipping_address else None
    data["billing_address"] = json.loads(o.billing_address) if o.billing_address else None
    data["shipping_method"] = o.shipping_method
    data["payment_method"] = o.payment_method
    return ok(data)


@router.post("/order/service/update-payment-status")
def update_payment_status(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    oid = payload.get("order_id") or payload.get("id")
    to_status = payload.get("payment_status")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id).with_for_update())
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    err = payment_transition_error(o.payment_status, to_status)
    if err:
        raise HTTPException(status_code=400, detail=err)
    if to_status in (PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUNDED):
        raise HTTPException(400, "退款状态只能通过退款单完成")
    if to_status == PAYMENT_PAID:
        raise HTTPException(400, "收款只能通过已验证的支付流程完成")
    o.payment_status = to_status
    db.commit()
    db.refresh(o)
    return ok(_row(o))


@router.post("/order/service/update-fulfillment-status")
def update_fulfillment_status(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    _authorize(account, shop_id)
    oid = payload.get("order_id") or payload.get("id")
    to_status = payload.get("fulfillment_status")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id).with_for_update())
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    err = fulfillment_transition_error(o.fulfillment_status, to_status)
    if err:
        raise HTTPException(status_code=400, detail=err)
    o.fulfillment_status = to_status
    db.commit()
    db.refresh(o)
    return ok(_row(o))


@router.post("/order/refund/create")
def refund_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    """创建退款单：payload = {order_id, amount, reason?}。"""
    _authorize(account, shop_id)
    oid = payload.get("order_id")
    amount = money(payload.get("amount"))
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id).with_for_update())
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    if o.payment_status not in (PAYMENT_PAID, PAYMENT_PARTIALLY_REFUNDED):
        raise HTTPException(status_code=400, detail="当前支付状态不可退款")
    require_reconciled_order(db, o.id)
    pending = db.scalars(select(OrderRefund).where(
        OrderRefund.order_id == oid, OrderRefund.shop_id == shop_id,
        OrderRefund.status == REFUND_PROCESSING,
    ).with_for_update()).all()
    refundable = o.paid_amount - o.refunded_amount - sum((r.amount for r in pending), Decimal("0.00"))
    if amount <= 0 or amount > refundable:
        raise HTTPException(status_code=400, detail=f"退款金额超出可退范围（最多 {refundable}）")

    r = OrderRefund(
        shop_id=shop_id,
        order_id=oid,
        refund_number=next_number(db, "REFUND"),
        amount=amount,
        reason=payload.get("reason"),
        status=REFUND_PROCESSING,
    )
    db.add(r)
    db.flush()

    db.commit()
    db.refresh(r)
    return ok(refund_row(r))


@router.post("/order/refund/update-status")
def refund_update(shop_id: int, payload: dict, db: Session = Depends(get_db),
                  account: dict = Depends(get_current_account)):
    _authorize(account, shop_id)
    return ok(finish_refund(db, shop_id, payload.get("refund_number"),
                            payload.get("status"), payload.get("amount"), payload.get("gateway_refund_id")))


@router.post("/payment/refund/callback")
async def refund_callback(payload: dict, request: Request, db: Session = Depends(get_db),
                          x_payment_signature: str | None = Header(default=None, alias="x-payment-signature")):
    """Signed demo contract only, NOT an integration with a real payment gateway."""
    await _verify(request, x_payment_signature)
    if type(payload.get("shop_id")) is not int:
        raise HTTPException(400, "shop_id 必填")
    return ok(finish_refund(db, payload["shop_id"], payload.get("refund_number"),
                            payload.get("status"), payload.get("amount"), payload.get("gateway_refund_id")))


@router.post("/payment/callback")
async def payment_callback(payload: dict, request: Request, db: Session = Depends(get_db),
                           x_payment_signature: str | None = Header(default=None, alias="x-payment-signature")):
    """Signed demo payment callback; database state provides durable idempotency."""
    await _verify(request, x_payment_signature)
    paid = payload.get("paid", True)
    if type(paid) is not bool:
        raise HTTPException(400, "paid 必须为布尔值")
    o = db.scalar(select(Order).where(Order.order_number == payload.get("order_number")).with_for_update())
    if o is None:
        raise HTTPException(404, "订单不存在")
    amount = money(payload.get("amount", str(o.total_amount))) if paid else Decimal("0.00")
    if paid and amount > o.total_amount:
        raise HTTPException(400, "实付金额超出订单金额")
    if o.payment_status != PAYMENT_PENDING:
        if ((paid and o.payment_status in (PAYMENT_PAID, PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUNDED)
             and o.paid_amount == amount) or (not paid and o.payment_status == PAYMENT_CANCELLED)):
            return ok(_row(o))
        raise HTTPException(409, "支付终态或金额冲突")
    o.payment_status = PAYMENT_PAID if paid else PAYMENT_CANCELLED
    o.paid_amount = amount
    db.commit()
    db.refresh(o)
    return ok(_row(o))
