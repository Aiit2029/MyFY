"""图片上传与列表接口（对齐 base/image/upload-image + list + group-list）。"""
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_account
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
    if file.content_type not in settings.upload_allow_types:
        raise HTTPException(status_code=415, detail=f"不允许的文件类型: {file.content_type}")

    content = await file.read()
    if len(content) > settings.upload_max_size_bytes:
        raise HTTPException(status_code=418, detail="文件超过大小限制")

    group = group_type or "common"
    # 随机文件名，落 shop 目录：uploads/{shop_id}/{group}/{date}/{uuid}.{ext}
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "bin"
    date_dir = datetime.now().strftime("%Y/%m/%d")
    rel_dir = Path(settings.upload_dir) / str(shop_id) / group / date_dir
    abs_dir = Path.cwd() / rel_dir
    abs_dir.mkdir(parents=True, exist_ok=True)
    fname = f"{uuid.uuid4().hex}.{ext}"
    (abs_dir / fname).write_bytes(content)

    # 存储路径对齐 Fecify：/{group}/{shop_id}/{date}/{fname}，带 /media 前缀由前端拼
    path = f"/{group}/{shop_id}/{date_dir}/{fname}"

    media = ImageMedia(
        shop_id=shop_id,
        name=file.filename or fname,
        path=path,
        group_type=group,
    )
    db.add(media)
    db.commit()
    db.refresh(media)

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
    # 简化：只返回系统分组（自定义分组需另表，后续补）
    return ok(SYSTEM_GROUPS)
