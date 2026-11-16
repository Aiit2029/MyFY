"""Explicit, bounded image migration after CSV import. Preview does no network I/O."""

import hashlib
import json
import time
from pathlib import Path
from threading import BoundedSemaphore
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import inspect, select

from app.core.config import settings
from app.models import (
    ImageMedia,
    Product,
    ProductImage,
    ProductImageMigration,
    ProductImportSource,
    ProductVariant,
    Shop,
)
from app.services.publication_guard import bump_epoch
from app.services.safe_image_fetch import SafeImageError, fetch_image

BATCH_LIMIT = 8
MAX_IMAGES = 2000
_MIGRATION_SLOTS = BoundedSemaphore(2)


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _digest(value):
    return hashlib.sha256(_json(value).encode()).hexdigest()


def _read(db, query):
    return list(db.scalars(query.with_for_update().execution_options(populate_existing=True)))


def _schema(db):
    from app.db.image_migration_schema import audit

    if audit(db.connection())["status"] != "schema_verified":
        raise HTTPException(503, "图片迁移记录表未准备好；请先审阅执行独立迁移")
    if db.bind.dialect.name == "mysql":
        ins = inspect(db.connection())
        for table in ("product", "product_variant", "product_image", "image_media", "product_import_source"):
            if ins.get_table_options(table).get("mysql_engine", "").lower() != "innodb":
                raise HTTPException(503, "图片迁移需要InnoDB事务表")


def _load(db, shop_id, product_id):
    if type(product_id) is not int or product_id <= 0:
        raise HTTPException(422, "product_id必须为正整数")
    # Same ordering as catalog writers: shop, product, variants, provenance, receipt.
    if not _read(db, select(Shop).where(Shop.id == shop_id)):
        raise HTTPException(404, "店铺不存在")
    products = _read(
        db, select(Product).where(Product.id == product_id, Product.shop_id == shop_id, Product.deleted == 0)
    )
    if not products:
        raise HTTPException(404, "商品不存在")
    if products[0].status == 1:
        raise HTTPException(409, "已发布目录商品必须先审计下架，再迁移图片")
    variants = _read(
        db,
        select(ProductVariant)
        .where(ProductVariant.product_id == product_id)
        .order_by(ProductVariant.position, ProductVariant.id),
    )
    sources = _read(
        db,
        select(ProductImportSource).where(
            ProductImportSource.product_id == product_id, ProductImportSource.shop_id == shop_id
        ),
    )
    if len(sources) != 1 or any(v.shop_id != shop_id for v in variants):
        raise HTTPException(409, "商品缺少唯一导入来源或规格归属不一致")
    source = sources[0]
    try:
        manifest = json.loads(source.manifest_json)
        images = manifest["images"]
        origin_variants = manifest["variants"]
        if not isinstance(images, list) or len(images) > MAX_IMAGES or len(origin_variants) != len(variants):
            raise ValueError
        by_position = {v.position: v for v in variants}
        if len(by_position) != len(variants) or {v["position"] for v in origin_variants} != set(by_position):
            raise ValueError
        for original in origin_variants:
            variant = by_position[original["position"]]
            for field in ("sku", "barcode", "option1", "option2", "option3"):
                if (getattr(variant, field) or "") != (original.get(field) or ""):
                    raise ValueError
        urls = list(dict.fromkeys(i["src"] for i in images))
        for item in images:
            if not isinstance(item["src"], str) or not item["src"] or len(item["src"]) > 2048:
                raise ValueError
            pos = item["position"]
            if type(pos) is not int or not 1 <= pos <= 2147483647:
                raise ValueError
            if item["variant_position"] is not None and (
                type(item["variant_position"]) is not int or item["variant_position"] not in by_position
            ):
                raise ValueError
        # A variant cannot be silently assigned competing source images.
        assignments = {}
        for i in images:
            vp = i["variant_position"]
            if vp is not None and vp in assignments and assignments[vp] != i["src"]:
                raise ValueError
            if vp is not None:
                assignments[vp] = i["src"]
    except (KeyError, ValueError, TypeError, AttributeError):
        raise HTTPException(409, "来源图片元数据或规格已变更，请先人工核对") from None
    source_digest = _digest(
        {
            "manifest": manifest,
            "source": source.source_store,
            "file": source.file_digest,
            "handle": source.handle_hash,
            "variants": [(v.id, v.position) for v in variants],
        }
    )
    receipts = _read(db, select(ProductImageMigration).where(ProductImageMigration.product_id == product_id))
    receipt = receipts[0] if receipts else None
    state = {"completed": {}, "history": {}}
    if receipt:
        if receipt.shop_id != shop_id or receipt.source_digest != source_digest:
            raise HTTPException(409, "来源或图片迁移记录已漂移")
        try:
            state = json.loads(receipt.state_json)
            if not isinstance(state["completed"], dict) or not isinstance(state["history"], dict):
                raise ValueError
            if any(url not in urls for url in state["completed"]):
                raise ValueError
            if len(state["history"]) > MAX_IMAGES:
                raise ValueError
            for key, value in state["history"].items():
                if (
                    not isinstance(key, str)
                    or len(key) != 64
                    or not isinstance(value, dict)
                    or value.get("product_id") != product_id
                    or type(value.get("migrated_images")) is not int
                    or not 1 <= value["migrated_images"] <= BATCH_LIMIT
                    or not isinstance(value.get("media_ids"), list)
                    or len(value["media_ids"]) != value["migrated_images"]
                ):
                    raise ValueError
        except (ValueError, TypeError, KeyError):
            raise HTTPException(409, "图片迁移记录损坏") from None
    gallery = _read(db, select(ProductImage).where(ProductImage.product_id == product_id))
    expected_gallery = set()
    expected_variants = {}
    try:
        for url, completed in state["completed"].items():
            media = db.scalar(
                select(ImageMedia)
                .where(ImageMedia.id == completed["media_id"], ImageMedia.shop_id == shop_id)
                .with_for_update()
            )
            if media is None or media.path != completed["path"]:
                raise ValueError
            root = Path(settings.upload_dir).resolve()
            prefix = f"/{shop_id}/imported/"
            if not media.path.startswith(prefix):
                raise ValueError
            target = (root / media.path.lstrip("/")).resolve()
            if not target.is_relative_to(root) or not target.is_file() or target.stat().st_size > 2 * 1024 * 1024:
                raise ValueError
            if hashlib.sha256(target.read_bytes()).hexdigest() != completed["sha256"]:
                raise ValueError
            for item in images:
                if item["src"] == url:
                    if item["variant_position"] is None:
                        expected_gallery.add((media.id, item["position"]))
                    else:
                        expected_variants[item["variant_position"]] = media.id
        if {(g.image_id, g.position) for g in gallery} != expected_gallery:
            raise ValueError
        if any(v.image_id != expected_variants.get(v.position) for v in variants):
            raise ValueError
    except (TypeError, KeyError, ValueError, OSError):
        raise HTTPException(409, "商品已有图片或关联/文件已被修改；禁止覆盖，请人工核对") from None
    selected = [url for url in urls if url not in state["completed"]][:BATCH_LIMIT]
    confirmation = _digest(
        {
            "shop": shop_id,
            "product": product_id,
            "source": source_digest,
            "completed": state["completed"],
            "selected": selected,
            "hosts": sorted(settings.image_migration_allowed_hosts),
            "version": 1,
        }
    )
    return {
        "product": products[0],
        "variants": by_position,
        "source_digest": source_digest,
        "images": images,
        "urls": urls,
        "selected": selected,
        "state": state,
        "receipt": receipt,
        "confirmation": confirmation,
    }


def preview_images(db, *, shop_id, product_id):
    _schema(db)
    data = _load(db, shop_id, product_id)
    pending = len(data["urls"]) - len(data["state"]["completed"])
    enabled = settings.image_migration_enabled and bool(settings.image_migration_allowed_hosts)
    result = {
        "product_id": product_id,
        "images": [
            dict(i, index=n, url=i["src"]) for n, i in enumerate(data["images"]) if i["src"] in data["selected"]
        ],
        "warnings": [
            "仅在确认后联系外部服务器；每批最多8个URL，图片将重新编码并移除元数据",
            "已有人工图片关联不会被覆盖；批次失败不落数据库",
        ],
        "confirmation_digest": data["confirmation"],
        "enabled": enabled,
        "limit": BATCH_LIMIT,
        "remaining_images": pending,
        "total_images": len(data["urls"]),
        "already_migrated": not pending,
    }
    if not enabled:
        result["warnings"].append("服务器默认禁用：需管理员启用并配置精确图片域名白名单")
    db.rollback()  # release snapshot locks; preview never writes or downloads
    return result


def migrate_images(db, **kwargs):
    """Per-worker admission prevents unbounded simultaneous download/decoder memory use."""
    if not _MIGRATION_SLOTS.acquire(blocking=False):
        raise HTTPException(429, "图片迁移繁忙，请稍后重新确认")
    try:
        return _migrate_images(db, **kwargs)
    finally:
        _MIGRATION_SLOTS.release()


def _migrate_images(db, *, shop_id, product_id, confirmation_digest, confirm_download):
    if confirm_download is not True:
        raise HTTPException(400, "必须明确confirm_download=true")
    if not settings.image_migration_enabled or not settings.image_migration_allowed_hosts:
        raise HTTPException(503, "图片下载默认关闭，需管理员配置精确域名白名单并启用")
    created_paths = []
    commit_attempted = False
    try:
        _schema(db)
        data = _load(db, shop_id, product_id)
        previous = data["state"]["history"].get(confirmation_digest)
        if previous:
            db.rollback()
            return {**previous, "replayed": True}
        if data["confirmation"] != confirmation_digest:
            raise HTTPException(409, "图片预检摘要失效，请重新预检")
        selected = data["selected"]
        if not selected:
            db.rollback()
            return {"product_id": product_id, "migrated_images": 0, "replayed": True, "media_ids": []}
        db.rollback()  # network MUST NOT hold transaction/row locks
        deadline = time.monotonic() + 60
        fetched = {}
        for url in selected:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise HTTPException(408, "图片批次超时；未保存，请重试更小批次")
            fetched[url] = fetch_image(
                url, allowed_hosts=settings.image_migration_allowed_hosts, timeout_seconds=min(30, remaining)
            )
        data = _load(db, shop_id, product_id)
        previous = data["state"]["history"].get(confirmation_digest)
        if previous:
            db.rollback()
            return {**previous, "replayed": True}
        if data["confirmation"] != confirmation_digest:
            raise HTTPException(409, "下载期间商品或来源已变更，结果未保存")
        root = Path(settings.upload_dir).resolve()
        destination = root / str(shop_id) / "imported"
        if not destination.resolve().is_relative_to(root):
            raise HTTPException(409, "图片目录不安全")
        destination.mkdir(parents=True, exist_ok=True)
        if not destination.resolve().is_relative_to(root):
            raise HTTPException(409, "图片目录不安全")
        bump_epoch(db, shop_id)
        ids = []
        for url, image in fetched.items():
            name = f"{uuid4().hex}.{image['extension']}"
            path = destination / name
            # Exclusive create; URL, alt text and original name never form a disk path.
            with path.open("xb") as output:
                created_paths.append(path)
                output.write(image["content"])
            relative = f"/{shop_id}/imported/{name}"
            media = ImageMedia(
                shop_id=shop_id,
                name=name,
                path=relative,
                group_type="product",
                width=image["width"],
                height=image["height"],
            )
            db.add(media)
            db.flush()
            ids.append(media.id)
            for item in data["images"]:
                if item["src"] != url:
                    continue
                if item["variant_position"] is None:
                    db.add(ProductImage(product_id=product_id, image_id=media.id, position=item["position"]))
                else:
                    data["variants"][item["variant_position"]].image_id = media.id
            data["state"]["completed"][url] = {"media_id": media.id, "path": relative, "sha256": image["sha256"]}
        result = {"product_id": product_id, "migrated_images": len(ids), "media_ids": ids, "replayed": False}
        data["state"]["history"][confirmation_digest] = result
        receipt = data["receipt"]
        if not receipt:
            receipt = ProductImageMigration(product_id=product_id, shop_id=shop_id, source_digest=data["source_digest"])
            db.add(receipt)
        receipt.state_json = _json(data["state"])
        db.flush()
        commit_attempted = True
        db.commit()
        return result
    except SafeImageError as exc:
        db.rollback()
        raise HTTPException(422, f"图片下载被安全策略拒绝：{exc}") from None
    except Exception:
        db.rollback()
        # After a failed COMMIT the outcome may be unknown: keep files for reconciliation,
        # never delete bytes that might already be referenced by a committed transaction.
        if not commit_attempted:
            for path in created_paths:
                path.unlink(missing_ok=True)
        raise
