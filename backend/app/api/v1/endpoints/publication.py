"""Explicit shop-authorized catalog review, publish, withdrawal and audit APIs."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.schemas.common import ok
from app.services.publication import (
    preview_publication,
    publication_audit,
    publish_product,
    review_publication,
    withdraw_product,
)

router = APIRouter()


@router.post("/product/publication/preview")
def preview(shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)):
    require_shop_access(account, shop_id)
    return ok(preview_publication(db, shop_id=shop_id, product_id=payload.get("product_id"), account=account))


@router.post("/product/publication/review")
def review(shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)):
    require_shop_access(account, shop_id)
    return ok(
        review_publication(
            db,
            shop_id=shop_id,
            product_id=payload.get("product_id"),
            account=account,
            snapshot_digest=payload.get("snapshot_digest"),
            evidence=payload.get("evidence"),
        )
    )


@router.post("/product/publication/publish")
def publish(shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)):
    require_shop_access(account, shop_id)
    return ok(
        publish_product(
            db,
            shop_id=shop_id,
            product_id=payload.get("product_id"),
            account=account,
            review_id=payload.get("review_id"),
            confirm_publish=payload.get("confirm_publish"),
        )
    )


@router.post("/product/publication/withdraw")
def withdraw(shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)):
    require_shop_access(account, shop_id)
    return ok(
        withdraw_product(
            db,
            shop_id=shop_id,
            product_id=payload.get("product_id"),
            account=account,
            publish_event_id=payload.get("publish_event_id"),
            reason_reference=payload.get("reason_reference"),
            confirm_withdraw=payload.get("confirm_withdraw"),
        )
    )


@router.post("/product/publication/audit")
def audit(shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)):
    require_shop_access(account, shop_id)
    return ok(
        publication_audit(
            db,
            shop_id=shop_id,
            product_id=payload.get("product_id"),
            account=account,
            limit=payload.get("limit", 50),
            offset=payload.get("offset", 0),
        )
    )
