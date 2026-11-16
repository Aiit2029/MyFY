"""系统配置接口：配送 / 支付 / 税收 / 搜索 / 任务 等，持久化到 shop_setting.system_config。

约定：`system_config` 是一个 JSON 对象，按 section 分组：
{
  "payment": [...],
  "shipping": [...],
  "tax": [...],
  "search": {...},
  "task": [...]
}
"""

import json

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.models import ShopSetting
from app.schemas.common import ok
from app.services.publication_guard import guard_config_write

router = APIRouter()


def _get_setting(db: Session, shop_id: int, *, for_write=False) -> ShopSetting | None:
    query = select(ShopSetting).where(ShopSetting.shop_id == shop_id)
    if for_write:
        query = query.with_for_update().execution_options(populate_existing=True)
    return db.scalar(query)


def _load_config(db: Session, shop_id: int, *, for_write=False) -> dict:
    s = _get_setting(db, shop_id, for_write=for_write)
    if s is None or not s.system_config:
        return {}
    try:
        return json.loads(s.system_config)
    except json.JSONDecodeError:
        return {}


def _save_config(db: Session, shop_id: int, config: dict) -> None:
    s = _get_setting(db, shop_id, for_write=True)
    if s is None:
        # 无 setting 时创建最小记录（site_name 必填，给占位）
        from app.models import Shop

        shop = db.scalar(select(Shop).where(Shop.id == shop_id))
        s = ShopSetting(shop_id=shop_id, site_name=shop.name if shop else "店铺")
        db.add(s)
    s.system_config = json.dumps(config, ensure_ascii=False)
    db.commit()


def _section(db: Session, shop_id: int, key: str, default):
    cfg = _load_config(db, shop_id)
    return cfg.get(key, default)


def _write_section(db: Session, shop_id: int, key: str, value) -> None:
    guard_config_write(db, shop_id)
    cfg = _load_config(db, shop_id, for_write=True)
    cfg[key] = value
    _save_config(db, shop_id, cfg)


# ---- 支付 ----


@router.get("/system/payment/list")
def payment_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(
        _section(
            db,
            shop_id,
            "payment",
            [
                {"key": "paypal", "name": "PayPal", "enabled": False},
                {"key": "stripe", "name": "Stripe", "enabled": False},
            ],
        )
    )


@router.post("/system/payment/save")
def payment_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    _write_section(db, shop_id, "payment", payload.get("list", []))
    return ok({"saved": True})


# ---- 配送 ----


@router.get("/system/shipping/list")
def shipping_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(_section(db, shop_id, "shipping", []))


@router.post("/system/shipping/save")
def shipping_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    _write_section(db, shop_id, "shipping", payload.get("list", []))
    return ok({"saved": True})


# ---- 税 ----


@router.get("/system/tax/get-custom-list")
def tax_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(_section(db, shop_id, "tax", []))


@router.post("/system/tax/save")
def tax_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    _write_section(db, shop_id, "tax", payload.get("list", []))
    return ok({"saved": True})


# ---- 搜索 ----


@router.get("/system/search/get")
def search_get(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(_section(db, shop_id, "search", {}))


@router.post("/system/search/save")
def search_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    _write_section(db, shop_id, "search", payload)
    return ok({"saved": True})


# ---- 任务（平台级字典，非 shop 隔离，仍返回静态；如需可扩展） ----


@router.get("/system/task/list")
def task_list(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global static catalog: authenticated, no shop data.
    return ok([])


@router.get("/system/task/task-types")
def task_types(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global static catalog: authenticated, no shop data.
    return ok([])


@router.get("/system/task/task-status")
def task_status(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global static catalog: authenticated, no shop data.
    return ok([])
