"""Explicit image preview/download endpoints, authenticated and shop scoped."""

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_account, require_shop_access, require_shop_object
from app.db.session import get_db
from app.models import ImageMedia
from app.schemas.common import ok
from app.services.image_migration import migrate_images, preview_images

router = APIRouter()


@router.post("/product/import/images/preview")
def images_preview(
    shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)
):
    require_shop_access(account, shop_id)
    return ok(preview_images(db, shop_id=shop_id, product_id=payload.get("product_id")))


@router.post("/product/import/images/commit")
def images_commit(
    shop_id: int, payload: dict, db: Session = Depends(get_db), account: dict = Depends(get_current_account)
):
    require_shop_access(account, shop_id)
    digest = payload.get("confirmation_digest")
    if not isinstance(digest, str) or len(digest) != 64:
        raise HTTPException(422, "需要预检返回的confirmation_digest")
    return ok(
        migrate_images(
            db,
            shop_id=shop_id,
            product_id=payload.get("product_id"),
            confirmation_digest=digest,
            confirm_download=payload.get("confirm_download"),
        )
    )


@router.get("/product/import/images/media/{media_id}")
def imported_media(
    media_id: int, shop_id: int, db: Session = Depends(get_db), account: dict = Depends(get_current_account)
):
    require_shop_access(account, shop_id)
    media = require_shop_object(db, ImageMedia, shop_id, media_id)
    prefix = f"/{shop_id}/imported/"
    if not media.path.startswith(prefix):
        raise HTTPException(404, "不是迁移图片")
    filename = media.path[len(prefix) :]
    if len(filename.split(".")) != 2:
        raise HTTPException(404, "无效媒体路径")
    stem, ext = filename.split(".")
    if len(stem) != 32 or any(c not in "0123456789abcdef" for c in stem) or ext not in ("jpg", "png", "webp"):
        raise HTTPException(404, "无效媒体路径")
    root = Path(settings.upload_dir).resolve()
    path = (root / str(shop_id) / "imported" / filename).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(404, "媒体文件不存在")
    return FileResponse(
        path,
        media_type={"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[ext],
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    )
