"""商品接口（对齐 product/manage/save 整包 upsert）。"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_object
from app.db.session import get_db
from app.models import ImageMedia, Product, ProductImportSource, ProductVariant, Shop
from app.schemas.common import ok, paginated
from app.services.publication_guard import bump_epoch

router = APIRouter()


@router.get("/product/manage/list")
def product_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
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
    require_shop_access(account, shop_id)
    # Serialize all product writers with imports for this shop.
    if db.scalar(select(Shop.id).where(Shop.id == shop_id).with_for_update()) is None:
        raise HTTPException(404, "店铺不存在")
    p_data = payload.get("product", payload)
    if not isinstance(p_data, dict) or not isinstance(payload.get("variants", []), list):
        raise HTTPException(422, "product必须是对象，variants必须是数组")
    for variant in payload.get("variants", []):
        if not isinstance(variant, dict):
            raise HTTPException(422, "variant必须是对象")
        if variant.get("image_id") is not None:
            require_shop_object(db, ImageMedia, shop_id, variant["image_id"])
    # This endpoint appends supplied variants. Preserve shop-wide SKU identity,
    # including identities already used by an audited published product.
    supplied_skus = []
    for variant in payload.get("variants", []):
        sku = variant.get("sku")
        if sku is not None:
            if not isinstance(sku, str) or len(sku) > 64 or sku != sku.strip():
                raise HTTPException(422, "sku must be a trimmed string of at most 64 characters")
            if sku:
                supplied_skus.append(sku.casefold())
    if len(set(supplied_skus)) != len(supplied_skus):
        raise HTTPException(409, "Duplicate SKU in supplied variants")
    if supplied_skus:
        existing_skus = db.scalars(
            select(ProductVariant.sku)
            .where(ProductVariant.shop_id == shop_id, ProductVariant.sku.is_not(None))
            .with_for_update()
        ).all()
        if set(supplied_skus).intersection(sku.casefold() for sku in existing_skus):
            raise HTTPException(409, "SKU already belongs to a shop variant; append would duplicate its identity")
    if "status" in p_data and (type(p_data["status"]) is not int or p_data["status"] not in (0, 1, 2)):
        raise HTTPException(422, "status必须是0草稿、1上架或2下架")
    product_id = p_data.get("id")
    prod = None
    if product_id is not None:
        if type(product_id) is not int or product_id <= 0:
            raise HTTPException(422, "product id must be a positive integer")
        # Authorization may have already established a REPEATABLE READ snapshot;
        # do not use a stale nonlocking read after waiting for the shop lock.
        prod = db.scalar(
            select(Product)
            .where(Product.id == product_id, Product.shop_id == shop_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if prod is None:
            raise HTTPException(404, "shop object not found")

    # Imported catalogs are staging records, never cleared for sale by a general save.
    # Source existence (including legacy imports) is authoritative; caller JSON cannot
    # forge review completion by changing or omitting the embedded policy metadata.
    if prod is not None and "status" in p_data:
        if type(p_data["status"]) is not int or p_data["status"] not in (0, 1, 2):
            raise HTTPException(422, "status必须是0草稿、1上架或2下架")
        if p_data["status"] == 1:
            if not inspect(db.connection()).has_table(ProductImportSource.__tablename__):
                raise HTTPException(503, "缺少导入来源结构，无法验证商品上架资格")
            imported = db.scalar(
                select(ProductImportSource.product_id)
                .where(ProductImportSource.product_id == prod.id)
                .with_for_update()
            )
            if imported is not None:
                raise HTTPException(409, "导入商品处于暂存隔离：币种、库存和履约未获发布核验，禁止通用接口上架")

    if prod is not None and prod.status == 1:
        if not inspect(db.connection()).has_table(ProductImportSource.__tablename__):
            raise HTTPException(503, "无法验证已发布商品来源")
        if (
            db.scalar(
                select(ProductImportSource.product_id)
                .where(ProductImportSource.product_id == prod.id)
                .with_for_update()
            )
            is not None
        ):
            raise HTTPException(409, "已发布导入商品禁止原地修改；先通过审计下架接口撤回")
    bump_epoch(db, shop_id)

    if prod is None:
        prod = Product(shop_id=shop_id)
        db.add(prod)

    for field in (
        "spu",
        "title",
        "sub_title",
        "body_html",
        "status",
        "type",
        "vendor",
        "is_tax",
        "meta_title",
        "meta_keywords",
        "meta_description",
        "sku_formula",
        "inventory_police",
    ):
        if field in p_data:
            setattr(prod, field, p_data[field])
    db.flush()  # 拿到 product id

    # variants：简单策略——全量重建该商品的 variant（整包风格）
    for v in payload.get("variants", []):
        db.add(
            ProductVariant(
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
            )
        )
    db.commit()
    db.refresh(prod)
    return ok({"id": prod.id, "title": prod.title})
