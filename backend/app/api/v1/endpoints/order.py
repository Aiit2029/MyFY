"""订单接口（双维度状态机 + 退款单 + 支付回调）。"""
import hashlib
import hmac
import json
from datetime import datetime

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_account
from app.db.session import get_db
from app.models import Order, OrderRefund, ShopSetting
from app.schemas.common import ok, paginated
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

router = APIRouter()

# 回调幂等去重表（内存版；生产应落库或分布式锁）。存 {order_number: (payment_status_after, paid_amount)}
# 仅用于演示重复回调去重，生产建议用回调事件表 + 唯一键。
_CALLBACK_SEEN: set[str] = set()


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


def _next_order_number(db: Session, shop_id: int) -> str:
    setting = db.scalar(select(ShopSetting).where(ShopSetting.shop_id == shop_id))
    prefix = (setting.order_number_prefix if setting and setting.order_number_prefix else "order")
    n = len(db.scalars(select(Order).where(Order.shop_id == shop_id)).all()) + 1
    ts = datetime.now().strftime("%Y%m%d%H%M%S")
    return f"{prefix}{ts}{n:06d}"


def _next_refund_number(db: Session, shop_id: int) -> str:
    n = len(db.scalars(select(OrderRefund).where(OrderRefund.shop_id == shop_id)).all()) + 1
    ts = datetime.now().strftime("%Y%m%d%H%M%S")
    return f"RF{ts}{n:06d}"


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
    items = db.scalars(select(Order).where(Order.shop_id == shop_id, Order.payment_status == PAYMENT_PENDING)).all()
    return ok([_row(o) for o in items])


@router.post("/order/service/create")
def order_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    items = payload.get("items", [])
    total = sum(float(x.get("price", 0)) * int(x.get("qty", 1)) for x in items)
    order = Order(
        shop_id=shop_id,
        customer_id=payload.get("customer_id"),
        order_number=_next_order_number(db, shop_id),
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
    oid = payload.get("id") or payload.get("order_id")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id))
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
    oid = payload.get("order_id") or payload.get("id")
    to_status = payload.get("payment_status")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id))
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    err = payment_transition_error(o.payment_status, to_status)
    if err:
        raise HTTPException(status_code=400, detail=err)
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
    oid = payload.get("order_id") or payload.get("id")
    to_status = payload.get("fulfillment_status")
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id))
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
    oid = payload.get("order_id")
    amount = float(payload.get("amount", 0))
    o = db.scalar(select(Order).where(Order.id == oid, Order.shop_id == shop_id))
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")
    if o.payment_status not in (PAYMENT_PAID, PAYMENT_PARTIALLY_REFUNDED):
        raise HTTPException(status_code=400, detail="当前支付状态不可退款")
    refundable = float(o.total_amount) - float(o.refunded_amount)
    if amount <= 0 or amount > refundable:
        raise HTTPException(status_code=400, detail=f"退款金额超出可退范围（最多 {refundable}）")

    r = OrderRefund(
        shop_id=shop_id,
        order_id=oid,
        refund_number=_next_refund_number(db, shop_id),
        amount=amount,
        reason=payload.get("reason"),
        status=REFUND_PROCESSING,
    )
    db.add(r)
    db.flush()

    # 更新订单退款累计与支付状态
    o.refunded_amount = float(o.refunded_amount) + amount
    if abs(float(o.refunded_amount) - float(o.total_amount)) < 0.01:
        o.payment_status = PAYMENT_REFUNDED
    else:
        o.payment_status = PAYMENT_PARTIALLY_REFUNDED
    db.commit()
    db.refresh(r)
    return ok({"refund_id": r.id, "refund_number": r.refund_number, "amount": str(r.amount)})


@router.post("/payment/callback")
def payment_callback(
    payload: dict,
    request: Request,
    db: Session = Depends(get_db),
    x_payment_signature: str | None = Header(default=None, alias="x-payment-signature"),
):
    """支付回调（验签 + 幂等）。

    - 签名：HMAC-SHA256(原始请求体, webhook_secret)，通过 `x-payment-signature` 头传入。
    - payload = {order_number, paid, amount?}。
    - 幂等：同一 order_number 的重复回调不再重复处理（内存去重，生产应落库）。
    """
    # 1) 验签（生产必须；开发环境 secret 为占位时可跳过）
    if settings.payment_webhook_secret != "CHANGE_ME_WEBHOOK_SECRET":
        raw_body = request.body() if hasattr(request, "body") else b""
        expected = hmac.new(
            settings.payment_webhook_secret.encode(),
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        if x_payment_signature is None or not hmac.compare_digest(expected, x_payment_signature):
            raise HTTPException(status_code=401, detail="回调签名校验失败")

    order_number = payload.get("order_number")
    paid = payload.get("paid", True)
    o = db.scalar(select(Order).where(Order.order_number == order_number))
    if o is None:
        raise HTTPException(status_code=404, detail="订单不存在")

    # 2) 幂等去重
    dedup_key = f"{order_number}:{'paid' if paid else 'unpaid'}"
    if dedup_key in _CALLBACK_SEEN:
        return ok(_row(o))
    _CALLBACK_SEEN.add(dedup_key)

    if paid:
        if o.payment_status == PAYMENT_PENDING:
            o.payment_status = PAYMENT_PAID
            o.paid_amount = float(payload.get("amount", o.total_amount))
            db.commit()
            db.refresh(o)
        return ok(_row(o))
    else:
        if o.payment_status == PAYMENT_PENDING:
            o.payment_status = PAYMENT_CANCELLED
            db.commit()
            db.refresh(o)
        return ok(_row(o))
