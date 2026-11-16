"""图片上传与列表接口（对齐 base/image/upload-image + list + group-list）。"""
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_account, require_shop_access
from app.db.session import get_db
from app.models import ImageMedia
from app.schemas.common import ok

router = APIRouter()

# 系统分组枚举（对齐 HAR 里 group-list 的 system 分组）
SYSTEM_GROUPS = [
    {"type": "system", "key": "product", "label": "产品分组"},
    {"type": "system", "key": "category", "label": "分类分组"},
    {"type": "system", "key": "editor", "label": "编辑器分组"},
    {"type": "system", "key": "diy", "label": "装修分组"},
    {"type": "system", "key": "common", "label": "通用分组"},
]


@router.post("/base/image/upload-image")
async def upload_image(
    shop_id: int,
    file: UploadFile = File(...),
    group_type: str = "",
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    group = group_type or "common"
    if group not in {item["key"] for item in SYSTEM_GROUPS}:
        raise HTTPException(status_code=422, detail="invalid image group")
    # Never derive executable/path suffixes from a client-supplied filename.
    extensions = {"image/gif": "gif", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
    ext = extensions.get(file.content_type)
    if not ext or file.content_type not in settings.upload_allow_types:
        raise HTTPException(status_code=415, detail="不允许的文件类型")

    # A bounded application read, before any directory/file or database write.
    content = await file.read(settings.upload_max_size_bytes + 1)
    if len(content) > settings.upload_max_size_bytes:
        raise HTTPException(status_code=413, detail="文件超过大小限制")

    date_dir = datetime.now().strftime("%Y/%m/%d")
    root = Path(settings.upload_dir).resolve()
    shop_root = root / str(shop_id)
    abs_dir = (shop_root / group / date_dir).resolve()
    if shop_root.resolve() != shop_root or not abs_dir.is_relative_to(shop_root):
        raise HTTPException(status_code=422, detail="invalid upload directory")
    abs_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{uuid.uuid4().hex}.{ext}"
    target = abs_dir / fname
    path = f"/{group}/{shop_id}/{date_dir}/{fname}"
    created = False
    try:
        # Exclusive create prevents overwriting (or cleaning up) a preexisting file.
        with target.open("xb") as output:
            created = True
            output.write(content)
        media = ImageMedia(shop_id=shop_id, name=file.filename or fname, path=path, group_type=group)
        db.add(media)
        db.commit()
    except Exception:
        try:
            db.rollback()
        finally:
            if created:
                target.unlink(missing_ok=True)
        raise
    # The commit succeeded: do not remove the file if a later refresh fails.

    return ok({"imagePaths": [{"path": path}]})


@router.get("/base/image/list")
def image_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    group_type: str = "",
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    q = select(ImageMedia).where(ImageMedia.shop_id == shop_id)
    if group_type:
        q = q.where(ImageMedia.group_type == group_type)
    items = db.scalars(q.order_by(ImageMedia.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    data = {
        "upload_img_max_size": settings.upload_max_size_bytes // 1024,
        "upload_img_allow_types": list(settings.upload_allow_types),
        "list": [
            {
                "id": m.id,
                "name": m.name,
                "path": m.path,
                "group_type": m.group_type,
                "shop_id": m.shop_id,
                "width": m.width,
                "height": m.height,
                "ratio": m.ratio,
            }
            for m in items
        ],
    }
    return ok(data)


@router.get("/base/image/group-list")
def image_group_list(
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    # Global static catalog: authenticated, no per-shop/custom groups.
    return ok(SYSTEM_GROUPS)
