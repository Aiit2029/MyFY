"""页面 / 重定向 保存接口（补齐接口表映射里"需补抓"的写接口）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_object, require_shop_objects
from app.db.session import get_db
from app.models import ShopPage, ShopRedirect
from app.schemas.common import ok

router = APIRouter()


# ---- 页面 ----

@router.get("/shop/page/list")
def page_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    items = db.scalars(select(ShopPage).where(ShopPage.shop_id == shop_id)).all()
    return ok([
        {"id": p.id, "handle": p.handle, "title": p.title, "is_title_show": p.is_title_show}
        for p in items
    ])


@router.post("/shop/page/save")
def page_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    pid = payload.get("id")
    if pid is not None:
        p = require_shop_object(db, ShopPage, shop_id, pid)
    else:
        p = None
    if p is None:
        p = ShopPage(shop_id=shop_id, handle=payload.get("handle", ""), title=payload.get("title", ""))
        db.add(p)
    for f in ("handle", "title", "meta_title", "body_html", "template_type",
              "is_title_show", "translate_type"):
        if f in payload:
            setattr(p, f, payload[f])
    db.commit()
    db.refresh(p)
    return ok({"id": p.id, "handle": p.handle})


@router.post("/shop/page/delete")
def page_delete(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    ids = payload.get("ids", [])
    for p in require_shop_objects(db, ShopPage, shop_id, ids):
        db.delete(p)
    db.commit()
    return ok({"deleted": len(ids)})


# ---- 重定向 ----

@router.get("/shop/redirect/types")
def redirect_types(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global static catalog: authenticated, no shop data.
    return ok([
        {"key": "301", "text": "301"},
        {"key": "302", "text": "302"},
    ])


@router.get("/shop/redirect/list")
def redirect_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    items = db.scalars(select(ShopRedirect).where(ShopRedirect.shop_id == shop_id)).all()
    return ok([
        {"id": r.id, "redirect_type": r.redirect_type, "from_path": r.from_path, "to_path": r.to_path}
        for r in items
    ])


@router.post("/shop/redirect/save")
def redirect_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    rid = payload.get("id")
    if rid is not None:
        r = require_shop_object(db, ShopRedirect, shop_id, rid)
    else:
        r = None
    if r is None:
        r = ShopRedirect(
            shop_id=shop_id,
            redirect_type=payload.get("redirect_type", "301"),
            from_path=payload.get("from_path", ""),
            to_path=payload.get("to_path", ""),
        )
        db.add(r)
    else:
        for f in ("redirect_type", "from_path", "to_path"):
            if f in payload:
                setattr(r, f, payload[f])
    db.commit()
    db.refresh(r)
    return ok({"id": r.id})


@router.post("/shop/redirect/delete")
def redirect_delete(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    ids = payload.get("ids", [])
    for r in require_shop_objects(db, ShopRedirect, shop_id, ids):
        db.delete(r)
    db.commit()
    return ok({"deleted": len(ids)})
