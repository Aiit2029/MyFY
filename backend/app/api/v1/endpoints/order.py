"""订单接口（对齐 order/service/get-order-list 等）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account
from app.db.session import get_db
from app.models import Order
from app.schemas.common import ok, paginated

router = APIRouter()


def _row(o: Order) -> dict:
    return {
        "id": o.id,
        "customer_id": o.customer_id,
        "order_number": o.order_number,
        "status": o.status,
        "currency": o.currency,
        "total_amount": str(o.total_amount),
    }


@router.get("/order/service/get-order-list")
def order_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    status: int | None = None,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    q = select(Order).where(Order.shop_id == shop_id)
    if status is not None:
        q = q.where(Order.status == status)
    total = len(db.scalars(q).all())
    items = db.scalars(q.order_by(Order.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    return ok(paginated([_row(o) for o in items], total, pageSize))


@router.get("/order/service/get-pending-order-list")
def pending_orders(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    items = db.scalars(select(Order).where(Order.shop_id == shop_id, Order.status == 1)).all()
    return ok([_row(o) for o in items])
