"""Shared catalog/config serialization and publication-generation invalidation."""

from fastapi import HTTPException
from sqlalchemy import inspect, select

from app.models.entities import Product, Shop
from app.models.product_import import ProductImportSource
from app.models.publication import PublicationEpoch


def lock_shop(db, shop_id):
    row = db.scalar(select(Shop).where(Shop.id == shop_id).with_for_update().execution_options(populate_existing=True))
    if row is None:
        raise HTTPException(404, "Shop not found")
    return row


def epoch_value(db, shop_id):
    row = db.scalar(
        select(PublicationEpoch)
        .where(PublicationEpoch.shop_id == shop_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return row.value if row else 0


def bump_epoch(db, shop_id):
    # Before the explicit additive migration there are no reviews to invalidate.
    if not inspect(db.connection()).has_table(PublicationEpoch.__tablename__):
        return
    row = db.scalar(
        select(PublicationEpoch)
        .where(PublicationEpoch.shop_id == shop_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        db.add(PublicationEpoch(shop_id=shop_id, value=1))
    elif row.value >= 9223372036854775806:
        raise HTTPException(409, "Publication generation exhausted")
    else:
        row.value += 1


def guard_config_write(db, shop_id):
    lock_shop(db, shop_id)
    if inspect(db.connection()).has_table(ProductImportSource.__tablename__):
        published = db.scalar(
            select(Product.id)
            .join(ProductImportSource, ProductImportSource.product_id == Product.id)
            .where(Product.shop_id == shop_id, Product.status == 1, Product.deleted == 0)
            .with_for_update()
            .limit(1)
        )
        if published is not None:
            raise HTTPException(409, "Unpublish imported catalog products before changing shop rules")
    bump_epoch(db, shop_id)
