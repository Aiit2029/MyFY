"""集合、评论、重定向、插件等接口。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account
from app.db.session import get_db
from app.models import (
    Addon,
    Collection,
    ProductReview,
    ShopRedirect,
)
from app.schemas.common import ok, paginated

router = APIRouter()


# ---- 集合 ----

@router.get("/product/collection/list")
def collection_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    q = select(Collection).where(Collection.shop_id == shop_id)
    total = len(db.scalars(q).all())
    items = db.scalars(q.order_by(Collection.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    data = [{"id": c.id, "handle": c.handle, "title": c.title, "type": c.type} for c in items]
    return ok(paginated(data, total, pageSize))


@router.post("/product/collection/create")
def collection_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    c = Collection(
        shop_id=shop_id,
        handle=payload.get("handle", ""),
        title=payload.get("title", ""),
        body_html=payload.get("body_html"),
        template_type=payload.get("template_type"),
        type=payload.get("type", 1),
        automated_type=payload.get("automated_type", 1),
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return ok({"id": c.id, "handle": c.handle})


@router.post("/product/collection/update")
def collection_update(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    cid = payload.get("id")
    c = db.scalar(select(Collection).where(Collection.id == cid, Collection.shop_id == shop_id))
    if c:
        for f in ("handle", "title", "body_html", "template_type", "automated_type"):
            if f in payload:
                setattr(c, f, payload[f])
        db.commit()
    return ok({"id": cid})


@router.post("/product/collection/delete")
def collection_delete(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    ids = payload.get("ids", [])
    for cid in ids:
        c = db.scalar(select(Collection).where(Collection.id == cid, Collection.shop_id == shop_id))
        if c:
            db.delete(c)
    db.commit()
    return ok({"deleted": len(ids)})


# ---- 评论 ----

@router.get("/product/review/get-review-list")
def review_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    q = select(ProductReview).where(ProductReview.shop_id == shop_id)
    total = len(db.scalars(q).all())
    items = db.scalars(q.order_by(ProductReview.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    data = [{"id": r.id, "product_id": r.product_id, "stars": r.stars, "status": r.status} for r in items]
    return ok(paginated(data, total, pageSize))


@router.post("/product/review/update")
def review_update(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    rid = payload.get("id")
    r = db.scalar(select(ProductReview).where(ProductReview.id == rid, ProductReview.shop_id == shop_id))
    if r and "status" in payload:
        r.status = payload["status"]
        db.commit()
    return ok({"id": rid})


# ---- 重定向 ----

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


# ---- 插件 ----

@router.get("/addons/list")
def addon_list(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    items = db.scalars(select(Addon)).all()
    return ok([{"identity": a.identity, "name": a.name, "addons_type": a.addons_type} for a in items])
