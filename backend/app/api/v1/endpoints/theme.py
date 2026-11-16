"""主题接口（对齐 theme/manage/get-addons-theme-list 等）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_object
from app.db.session import get_db
from app.models import ShopTheme, ThemeTemplate
from app.schemas.common import ok

router = APIRouter()


@router.get("/theme/manage/get-addons-theme-list")
def theme_templates(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global theme catalog: authenticated, no per-shop configuration.
    items = db.scalars(select(ThemeTemplate)).all()
    return ok([
        {"identity": t.identity, "name": t.name, "description": t.description, "img": t.img}
        for t in items
    ])


@router.get("/theme/manage/get-shop-theme-list")
def shop_themes(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    items = db.scalars(select(ShopTheme).where(ShopTheme.shop_id == shop_id)).all()
    return ok([
        {
            "id": t.id,
            "shop_id": t.shop_id,
            "identity": t.identity,
            "name": t.name,
            "is_default": t.is_default,
            "type": t.type,
        }
        for t in items
    ])


@router.post("/theme/manage/shop-add-theme")
def shop_add_theme(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    identity = payload.get("theme_identity", "")
    name = payload.get("name")
    t = ShopTheme(shop_id=shop_id, identity=identity, name=name)
    db.add(t)
    db.commit()
    db.refresh(t)
    return ok({"id": t.id, "identity": t.identity})


@router.post("/theme/manage/shop-delete-theme")
def shop_delete_theme(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    theme_id = payload.get("theme_id")
    t = require_shop_object(db, ShopTheme, shop_id, theme_id)
    if t:
        db.delete(t)
        db.commit()
    return ok({"deleted": theme_id})


@router.post("/theme/diy/publish")
def theme_publish(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    theme_id = payload.get("theme_id")
    t = require_shop_object(db, ShopTheme, shop_id, theme_id)
    if t:
        t.config = payload.get("config") if payload.get("config") else t.config
        db.commit()
    return ok({"published": theme_id})
