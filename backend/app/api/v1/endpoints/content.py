"""页面 / 重定向 保存接口（补齐接口表映射里"需补抓"的写接口）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account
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
    pid = payload.get("id")
    if pid:
        p = db.scalar(select(ShopPage).where(ShopPage.id == pid, ShopPage.shop_id == shop_id))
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
    ids = payload.get("ids", [])
    for pid in ids:
        p = db.scalar(select(ShopPage).where(ShopPage.id == pid, ShopPage.shop_id == shop_id))
        if p:
            db.delete(p)
    db.commit()
    return ok({"deleted": len(ids)})


# ---- 重定向 ----

@router.get("/shop/redirect/types")
def redirect_types(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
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
    rid = payload.get("id")
    if rid:
        r = db.scalar(select(ShopRedirect).where(ShopRedirect.id == rid, ShopRedirect.shop_id == shop_id))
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
    ids = payload.get("ids", [])
    for rid in ids:
        r = db.scalar(select(ShopRedirect).where(ShopRedirect.id == rid, ShopRedirect.shop_id == shop_id))
        if r:
            db.delete(r)
    db.commit()
    return ok({"deleted": len(ids)})
