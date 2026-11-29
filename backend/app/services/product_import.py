"""Bounded, create-only Shopify imports. No network calls or image downloads."""

import hashlib
import json
import re

from fastapi import HTTPException
from sqlalchemy import inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Product, ProductImportBatch, ProductImportSource, ProductVariant, Shop, ShopSetting
from app.services.import_policy import evaluate_import_policy
from app.services.import_provenance import capture_source_snapshots
from app.services.publication_guard import bump_epoch
from app.services.shopify_csv import parse_shopify_csv

IMPORT_VERSION = 1
DRAFT_STATUS = 0  # Local import staging convention: never copy external published/active status.


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _hash(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _schema(db):
    from app.db.product_import_migration import audit

    inspector = inspect(db.connection())
    if audit(db.connection())["status"] != "schema_verified":
        raise HTTPException(503, "商品导入表未迁移或结构不兼容；请先由管理员审阅导入迁移说明")
    if db.bind.dialect.name == "mysql":
        for name in (
            "shop",
            "shop_setting",
            "product",
            "product_variant",
            "product_import_batch",
            "product_import_source",
        ):
            if inspector.get_table_options(name).get("mysql_engine", "").lower() != "innodb":
                raise HTTPException(503, "导入仅支持事务型InnoDB表")
    elif db.bind.dialect.name != "sqlite":
        raise HTTPException(503, "当前数据库不支持商品导入")


def _target(db, shop_id, source_store, currency, lock=False):
    if not isinstance(source_store, str) or not re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,63}", source_store):
        raise HTTPException(400, "source_store须为1-64位小写来源标识，不是URL")
    if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
        raise HTTPException(400, "currency须为明确的三位大写币种代码")
    query = select(Shop).where(Shop.id == shop_id)
    if lock:
        query = query.with_for_update()
    if db.scalar(query) is None:
        raise HTTPException(404, "店铺不存在")
    setting_query = select(ShopSetting).where(ShopSetting.shop_id == shop_id)
    if lock:
        setting_query = setting_query.with_for_update()
    setting = db.scalar(setting_query.execution_options(populate_existing=True))
    if setting is None or currency != setting.currency:
        raise HTTPException(409, "声明的来源币种必须与目标店铺币种一致；不会自动换汇")


def _prepare(
    content,
    shop_id,
    source_store,
    currency,
    source_format="shopify",
    *,
    conflicts=(),
    target_currency_mismatch=False,
):
    if source_format not in ("shopify", "catalog-v1"):
        raise HTTPException(400, "source_format仅支持shopify或catalog-v1，不自动猜测格式")
    if source_format == "shopify":
        parsed = parse_shopify_csv(content)
    else:
        from app.services.catalog_csv import parse_catalog_csv

        parsed = parse_catalog_csv(content, source_format)
    snapshots = {}
    if not parsed["errors"] and parsed["products"]:
        try:
            snapshots = capture_source_snapshots(content, source_format)
            if set(snapshots) != {item["handle"] for item in parsed["products"]}:
                raise ValueError("Source provenance does not match parsed products")
        except ValueError:
            raise HTTPException(422, "CSV来源快照校验未通过，未写入任何商品") from None
    policy = evaluate_import_policy(
        parsed,
        source_format=source_format,
        conflicts=conflicts,
        target_currency_mismatch=target_currency_mismatch,
    )
    plan = {
        "version": IMPORT_VERSION,
        "shop_id": shop_id,
        "source_store": source_store,
        "source_format": source_format,
        "currency": currency,
        "file_digest": parsed["digest"],
        "products": parsed["products"],
        "warnings": parsed["warnings"],
        "draft_status": DRAFT_STATUS,
        # Policy decisions are part of the confirmation contract. A replay of a
        # previously accepted plan must never silently use a newer policy.
        "policy": policy,
        "source_snapshots": snapshots,
    }
    return parsed, policy, _hash(_json(plan)), snapshots


def _conflicts(db, shop_id, source_store, products):
    issues = []
    for item in products:
        source = db.scalar(
            select(ProductImportSource)
            .where(
                ProductImportSource.shop_id == shop_id,
                ProductImportSource.source_store == source_store,
                ProductImportSource.handle_hash == _hash(item["handle"]),
            )
            .with_for_update()
        )
        if source is not None:
            issues.append({"handle": item["handle"], "reason": "此来源handle已导入；第一版不覆盖现有商品"})
    skus = [v["sku"] for p in products for v in p["variants"] if v.get("sku")]
    if skus:
        wanted = {sku.casefold() for sku in skus}
        # Same case-fold policy as file validation, independent of DB collation.
        candidates = db.scalars(
            select(ProductVariant.sku)
            .where(ProductVariant.shop_id == shop_id, ProductVariant.sku.is_not(None))
            .with_for_update()
        ).all()
        existing = [sku for sku in candidates if sku.casefold() in wanted]
        if existing:
            issues.append({"reason": "SKU已存在于目标店铺；禁止重复创建", "skus": sorted(set(existing))})
    return issues


def _replay_issue(prior, confirmation, policy):
    """Never invent new policy provenance for a historical receipt."""
    if prior is None:
        return None
    try:
        stored = json.loads(prior.result_json)
    except (TypeError, ValueError):
        return "历史回执无效；不自动重导或改写，请由管理员审阅迁移后处理"
    if not isinstance(stored, dict) or "policy" not in stored:
        return "历史回执缺少版本化导入策略；不自动重导或改写，请由管理员审阅迁移后处理"
    if prior.confirmation_digest != confirmation or stored["policy"] != policy:
        return "历史导入参数或策略与本次不一致；不会重复创建，请由管理员核对历史回执"
    return None


def preview_import(db: Session, *, shop_id, source_store, currency, content, source_format="shopify"):
    _schema(db)
    _target(db, shop_id, source_store, currency)
    parsed, policy, confirmation, snapshots = _prepare(content, shop_id, source_store, currency, source_format)
    prior = db.get(ProductImportBatch, (shop_id, source_store, parsed["digest"]))
    conflicts = [] if prior or parsed["errors"] else _conflicts(db, shop_id, source_store, parsed["products"])
    # Conflicts are part of the policy contract and therefore of the digest. This
    # keeps a preview that observed a conflict from being replayed as clean.
    if conflicts and not prior and not parsed["errors"]:
        parsed, policy, confirmation, snapshots = _prepare(
            content, shop_id, source_store, currency, source_format, conflicts=conflicts
        )
    replay_issue = _replay_issue(prior, confirmation, policy)
    can_commit = (
        not parsed["errors"]
        and not conflicts
        and not policy["hard_blocks"]
        and bool(parsed["products"])
        and not replay_issue
    )
    return {
        **parsed,
        "policy": policy,
        "confirmation_digest": confirmation,
        "source_store": source_store,
        "currency": currency,
        "source_format": source_format,
        "target_status": DRAFT_STATUS,
        "conflicts": conflicts,
        "already_imported": prior is not None,
        "replay_blocked_reason": replay_issue,
        "can_commit": can_commit,
        "limitations": [
            "仅创建草稿，不自动上架或覆盖；发布始终被阻断",
            "CSV无法证明来源币种；币种仅作目标店铺一致性校验，不自动换汇",
            "图片URL仅保留元数据，不下载或创建图片",
            "库存、履约、税务、市场、翻译、合集、插件及来源状态等语义仅暂存待审",
        ],
    }


def commit_import(
    db: Session,
    *,
    shop_id,
    source_store,
    currency,
    content,
    confirmation_digest,
    account_id,
    accept_warnings=False,
    source_format="shopify",
):
    try:
        _schema(db)
        _target(db, shop_id, source_store, currency, lock=True)
        parsed, policy, confirmation, snapshots = _prepare(content, shop_id, source_store, currency, source_format)
        if parsed["errors"] or not parsed["products"] or policy["hard_blocks"]:
            raise HTTPException(
                422,
                {"message": "CSV预检未通过，未导入任何商品", "errors": parsed["errors"], "policy": policy},
            )
        if confirmation_digest != confirmation:
            raise HTTPException(409, "确认摘要不匹配，请重新预检；文件、目标、币种或导入策略已变更")
        if (parsed["warnings"] or policy["review_required"]) and not accept_warnings:
            raise HTTPException(409, "需明确accept_warnings确认预检警告与暂存待审策略后导入")
        prior = db.scalar(
            select(ProductImportBatch)
            .where(
                ProductImportBatch.shop_id == shop_id,
                ProductImportBatch.source_store == source_store,
                ProductImportBatch.file_digest == parsed["digest"],
            )
            .with_for_update()
        )
        if prior:
            replay_issue = _replay_issue(prior, confirmation, policy)
            if replay_issue:
                raise HTTPException(409, replay_issue)
            return {**json.loads(prior.result_json), "replayed": True}
        conflicts = _conflicts(db, shop_id, source_store, parsed["products"])
        if conflicts:
            blocked_policy = evaluate_import_policy(parsed, source_format=source_format, conflicts=conflicts)
            raise HTTPException(
                409,
                {"message": "导入冲突，未写入任何商品", "conflicts": conflicts, "policy": blocked_policy},
            )
        bump_epoch(db, shop_id)
        results = []
        for item in parsed["products"]:
            product = Product(
                shop_id=shop_id,
                title=item["title"],
                body_html=item.get("body_html"),
                vendor=item.get("vendor"),
                meta_title=item.get("meta_title"),
                meta_description=item.get("meta_description"),
                status=DRAFT_STATUS,
                tags=_json(item.get("tags", [])),
                options=_json(item.get("options", [])),
            )
            db.add(product)
            db.flush()
            for variant in item["variants"]:
                db.add(ProductVariant(shop_id=shop_id, product_id=product.id, **variant))
            db.add(
                ProductImportSource(
                    shop_id=shop_id,
                    source_store=source_store,
                    handle_hash=_hash(item["handle"]),
                    source_handle=item["handle"],
                    product_id=product.id,
                    file_digest=parsed["digest"],
                    manifest_json=_json(
                        {**item, "import_policy": policy, "source_snapshot": snapshots[item["handle"]]}
                    ),
                )
            )
            results.append(
                {
                    "handle": item["handle"],
                    "product_id": product.id,
                    "variants": len(item["variants"]),
                    "status": DRAFT_STATUS,
                }
            )
        result = {
            "created_products": len(results),
            "created_variants": sum(r["variants"] for r in results),
            "products": results,
            "file_digest": parsed["digest"],
            "images_downloaded": 0,
            "currency": currency,
            "source_format": source_format,
            "policy": policy,
            "replayed": False,
        }
        db.add(
            ProductImportBatch(
                shop_id=shop_id,
                source_store=source_store,
                file_digest=parsed["digest"],
                confirmation_digest=confirmation,
                account_id=account_id,
                currency=currency,
                result_json=_json(result),
            )
        )
        db.commit()
        return result
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "导入唯一约束冲突；整批已回滚，请重新预检") from None
    except Exception:
        db.rollback()
        raise
