"""CSV policy preview and explicit draft staging; no publish or remote fetching.

Service responses retain the versioned policy in preview, commit, and replay.
``accept_warnings`` acknowledges staged review; it never grants publication or
image-download permission and never verifies a CSV's source currency.
"""

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.schemas.common import ok
from app.services.product_import import commit_import, preview_import

router = APIRouter()
MAX_BYTES = 2 * 1024 * 1024


async def _content(file):
    content = await file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "CSV不能超过2MiB")
    return content


@router.post("/product/import/shopify/preview")
async def shopify_preview(
    shop_id: int,
    file: UploadFile = File(...),
    source_store: str = Form(...),
    currency: str = Form(...),
    source_format: str = Form("shopify"),
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(
        preview_import(
            db,
            shop_id=shop_id,
            source_store=source_store,
            currency=currency,
            source_format=source_format,
            content=await _content(file),
        )
    )


@router.post("/product/import/shopify/commit")
async def shopify_commit(
    shop_id: int,
    file: UploadFile = File(...),
    source_store: str = Form(...),
    currency: str = Form(...),
    confirmation_digest: str = Form(...),
    accept_warnings: bool = Form(False),
    source_format: str = Form("shopify"),
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    return ok(
        commit_import(
            db,
            shop_id=shop_id,
            source_store=source_store,
            currency=currency,
            content=await _content(file),
            confirmation_digest=confirmation_digest,
            account_id=account["account_id"],
            accept_warnings=accept_warnings,
            source_format=source_format,
        )
    )
