"""优惠券接口（对齐 coupon/manage/create + delete + list + generate-coupon-code）。"""
import secrets

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_objects
from app.db.session import get_db
from app.models import Coupon
from app.schemas.common import ok, paginated

router = APIRouter()


@router.get("/coupon/manage/list")
def coupon_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    q = select(Coupon).where(Coupon.shop_id == shop_id, Coupon.deleted == 0)
    total = len(db.scalars(q).all())
    items = db.scalars(q.order_by(Coupon.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    data = [
        {"id": c.id, "title": c.title, "code": c.code, "value_type": c.value_type, "value": str(c.value)}
        for c in items
    ]
    return ok(paginated(data, total, pageSize))


@router.post("/coupon/manage/create")
def coupon_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    c = Coupon(
        shop_id=shop_id,
        title=payload.get("title", ""),
        code=payload.get("code", ""),
        value_type=payload.get("value_type", 2),
        value=payload.get("value", 0),
        status=payload.get("status", 1),
        usage_count_per_customer=payload.get("usage_count_per_customer", 0),
        usage_limit=payload.get("usage_limit", 0),
        starts_at=payload.get("starts_at"),
        ends_at=payload.get("ends_at"),
        minimum_requirements_type=payload.get("minimum_requirements_type", 1),
        prerequisite_subtotal=payload.get("prerequisite_subtotal"),
        prerequisite_quantity=payload.get("prerequisite_quantity"),
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return ok({"id": c.id, "code": c.code})


@router.post("/coupon/manage/delete")
def coupon_delete(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    ids = payload.get("ids", [])
    for c in require_shop_objects(db, Coupon, shop_id, ids):
        c.deleted = 1
    db.commit()
    return ok({"deleted": len(ids)})


@router.post("/coupon/manage/generate-coupon-code")
def coupon_generate_code(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))
    return ok({"code": code})
