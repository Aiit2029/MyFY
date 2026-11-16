"""店铺设置接口（对齐 system/basic/get + set）。"""

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.models import ShopSetting
from app.schemas.common import ok
from app.services.publication_guard import guard_config_write

router = APIRouter()


def _ensure_setting(db: Session, shop_id: int, *, for_write=False) -> ShopSetting | None:
    query = select(ShopSetting).where(ShopSetting.shop_id == shop_id)
    if for_write:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.scalar(query)


@router.get("/system/basic/get")
def get_basic(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    s = _ensure_setting(db, shop_id)
    if s is None:
        return ok(None)
    return ok(
        {
            "site_name": s.site_name,
            "site_logo": s.site_logo,
            "site_ico": s.site_ico,
            "site_email": s.site_email,
            "language": s.language,
            "currency": s.currency,
            "timezone": s.timezone,
            "order_number_prefix": s.order_number_prefix,
            "order_number_suffix": s.order_number_suffix,
            "handle_type": s.handle_type,
            "order_guest_query": s.order_guest_query,
        }
    )


@router.post("/system/basic/set")
def set_basic(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    guard_config_write(db, shop_id)
    s = _ensure_setting(db, shop_id, for_write=True)
    if s is None:
        s = ShopSetting(shop_id=shop_id, site_name=payload.get("site_name", ""))
        db.add(s)
    for field in (
        "site_name",
        "site_logo",
        "site_ico",
        "site_email",
        "language",
        "currency",
        "timezone",
        "order_number_prefix",
        "order_number_suffix",
        "handle_type",
        "order_guest_query",
    ):
        if field in payload:
            setattr(s, field, payload[field])
    db.commit()
    db.refresh(s)
    return ok({"site_name": s.site_name})
