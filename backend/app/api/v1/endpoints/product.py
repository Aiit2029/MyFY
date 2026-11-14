"""商品接口（对齐 product/manage/save 整包 upsert）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account
from app.db.session import get_db
from app.models import Product, ProductVariant
from app.schemas.common import ok, paginated

router = APIRouter()


@router.get("/product/manage/list")
def product_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    q = select(Product).where(Product.shop_id == shop_id, Product.deleted == 0)
    total = len(db.scalars(q).all())  # 简化，生产用 count()
    items = db.scalars(q.order_by(Product.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    rows = [{"id": p.id, "title": p.title, "spu": p.spu, "status": p.status} for p in items]
    return ok(paginated(rows, total, pageSize))


@router.post("/product/manage/save")
def product_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    """整包 upsert：product + variants + images。

    payload 约定对齐 HAR：{"product": {...}, "variants": [...], "images": [...]}
    这里先落 product 与 variants，images 关联表后续补。
    """
    p_data = payload.get("product", payload)
    product_id = p_data.get("id")

    if product_id:
        prod = db.scalar(select(Product).where(Product.id == product_id, Product.shop_id == shop_id))
    else:
        prod = None

    if prod is None:
        prod = Product(shop_id=shop_id)
        db.add(prod)

    for field in ("spu", "title", "sub_title", "body_html", "status", "type", "vendor",
                  "is_tax", "meta_title", "meta_keywords", "meta_description", "sku_formula",
                  "inventory_police"):
        if field in p_data:
            setattr(prod, field, p_data[field])
    db.flush()  # 拿到 product id

    # variants：简单策略——全量重建该商品的 variant（整包风格）
    for v in payload.get("variants", []):
        db.add(ProductVariant(
            shop_id=shop_id,
            product_id=prod.id,
            title=v.get("title"),
            price=v.get("price", 0),
            compare_at_price=v.get("compare_at_price", 0),
            cost_price=v.get("cost_price", 0),
            sku=v.get("sku"),
            barcode=v.get("barcode"),
            qty=v.get("qty", 0),
            gram=v.get("gram", 0),
            weight=v.get("weight", 0),
            weight_unit=v.get("weight_unit", "g"),
            option1=v.get("option1"),
            option2=v.get("option2"),
            option3=v.get("option3"),
            image_id=v.get("image_id"),
            position=v.get("position", 0),
            buy_min_count=v.get("buy_min_count", 0),
        ))
    db.commit()
    db.refresh(prod)
    return ok({"id": prod.id, "title": prod.title})
