"""Two-person catalog publication with short-lived snapshot-bound attestations.

This validates local consistency and records accountable operator attestations;
it never contacts evidence providers or certifies tax/shipping correctness.
"""

import hashlib
import json
import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import inspect, select

from app.core.security import require_shop_access
from app.models.entities import ManagerAccount, ManagerRole, Product, ProductImage, ProductVariant, Shop, ShopSetting
from app.models.product_import import ProductImportSource
from app.models.publication import PublicationEvent, PublicationReview
from app.services.import_policy import POLICY_VERSION
from app.services.publication_guard import bump_epoch, epoch_value, lock_shop
from app.services.shopify_csv import _safe_body

RULES_VERSION = "publication-v1"
REVIEW_LIFETIME = timedelta(minutes=15)
MAX_EVIDENCE_AGE = timedelta(hours=24)
_REFERENCE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{2,159}\Z")
_CURRENCY = re.compile(r"[A-Z]{3}\Z")


def now():
    return datetime.now(UTC).replace(tzinfo=None)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def reject(message, code=409):
    raise HTTPException(code, message)


def locked(db, query):
    return db.scalars(query.with_for_update().execution_options(populate_existing=True)).all()


def require_publication_permission(db, account, shop_id, action):
    """Publication grants checked LIVE, never inferred from signed shop_ids alone."""
    require_shop_access(account, shop_id)
    lock_shop(db, shop_id)  # All catalog writers serialize before taking other locks.
    rows = db.scalars(
        select(ManagerAccount)
        .where(ManagerAccount.id == account.get("account_id"))
        .with_for_update(read=True)
        .execution_options(populate_existing=True)
    ).all()
    manager = rows[0] if rows else None
    if manager is None or manager.status != 1 or manager.role_id is None:
        reject("Publication permission denied", 403)
    roles = db.scalars(
        select(ManagerRole)
        .where(ManagerRole.id == manager.role_id)
        .with_for_update(read=True)
        .execution_options(populate_existing=True)
    ).all()
    try:
        permissions = json.loads(roles[0].permissions)
        grants = permissions["publication"][action]
        shops = permissions["shop_ids"]
        if any(
            type(xs) is not list or not xs or any(type(i) is not int or i <= 0 for i in xs) or shop_id not in xs
            for xs in (grants, shops)
        ):
            raise ValueError
    except (IndexError, KeyError, TypeError, ValueError):
        reject("Publication permission denied", 403)
    return manager.id


def _schema(db):
    from app.db.publication_migration import audit

    if audit(db.connection())["status"] != "schema_verified":
        reject("Explicit publication schema migration is required", 503)
    if db.bind.dialect.name == "mysql":
        inspector = inspect(db.connection())
        for name in ("shop_setting", "product_variant", "product_import_source", "product_image", "manager_role"):
            if inspector.get_table_options(name).get("mysql_engine", "").lower() != "innodb":
                reject("Publication requires transactional InnoDB tables", 503)


def row_values(row):
    result = {}
    for column in row.__table__.columns:
        value = getattr(row, column.name)
        if isinstance(value, Decimal):
            value = str(value)
        elif isinstance(value, datetime):
            value = value.isoformat()
        result[column.name] = value
    return result


def _load(db, shop_id, product_id):
    if type(product_id) is not int or product_id <= 0:
        reject("Positive product_id required", 422)
    shops = locked(db, select(Shop).where(Shop.id == shop_id))
    products = locked(db, select(Product).where(Product.shop_id == shop_id, Product.id == product_id))
    if not shops or not products or products[0].deleted:
        reject("Product not found", 404)
    product = products[0]
    settings = locked(db, select(ShopSetting).where(ShopSetting.shop_id == shop_id))
    if not settings:
        reject("Shop settings missing")
    setting = settings[0]
    variants = locked(
        db, select(ProductVariant).where(ProductVariant.product_id == product_id).order_by(ProductVariant.id)
    )
    sources = locked(db, select(ProductImportSource).where(ProductImportSource.product_id == product_id))
    images = locked(db, select(ProductImage).where(ProductImage.product_id == product_id).order_by(ProductImage.id))
    if len(sources) != 1 or sources[0].shop_id != shop_id:
        reject("Exactly one same-shop import source required")
    try:
        config = json.loads(setting.system_config or "{}")
        manifest = json.loads(sources[0].manifest_json)
        policy = manifest["import_policy"]
        if (
            not isinstance(config, dict)
            or not isinstance(manifest, dict)
            or policy["version"] != POLICY_VERSION
            or policy["hard_blocks"]
            or policy["publication_blocked"] is not True
            or not isinstance(policy["review_fields"], dict)
            or manifest["source_snapshot"]["file_digest"] != sources[0].file_digest
        ):
            raise ValueError
    except (TypeError, ValueError, KeyError):
        reject("Valid versioned source policy and provenance required")
    own_skus = {v.sku.casefold() for v in variants if v.sku}
    other_variants = locked(
        db,
        select(ProductVariant).where(
            ProductVariant.shop_id == shop_id, ProductVariant.product_id != product_id, ProductVariant.sku.is_not(None)
        ),
    )
    duplicate_skus = any(v.sku.casefold() in own_skus for v in other_variants)
    snapshot = {
        "rules_version": RULES_VERSION,
        "epoch": epoch_value(db, shop_id),
        "identity_conflicts": duplicate_skus,
        "shop": row_values(shops[0]),
        "product": row_values(product),
        "variants": [row_values(v) for v in variants],
        "images": [row_values(i) for i in images],
        "setting": {
            "currency": setting.currency,
            "language": setting.language,
            "timezone": setting.timezone,
            "config_digest": digest(config),
            "shipping_digest": digest(config.get("shipping", [])),
            "tax_digest": digest(config.get("tax", [])),
        },
        "source": {
            "store": sources[0].source_store,
            "handle_hash": sources[0].handle_hash,
            "file_digest": sources[0].file_digest,
            "manifest_digest": digest(manifest),
        },
    }
    return product, variants, config, policy, snapshot


def _blockers(product, variants, config, policy, snapshot):
    blockers = []
    if snapshot["identity_conflicts"]:
        blockers.append("sku_conflict_in_shop")
    if snapshot["shop"]["status"] != 1:
        blockers.append("shop_inactive")
    if product.status not in (0, 2):
        blockers.append("product_not_draft_or_offline")
    if not product.title or not product.title.strip() or not product.body_html:
        blockers.append("title_and_safe_description_required")
    elif _safe_body(product.body_html) != product.body_html:
        blockers.append("description_not_safe_normalized_html")
    if not _CURRENCY.fullmatch(snapshot["setting"]["currency"] or ""):
        blockers.append("invalid_currency")
    if product.inventory_police != 1:
        blockers.append("explicit_inventory_tracking_required")
    if product.is_tax not in (1, 2):
        blockers.append("explicit_tax_mode_required")
    if snapshot["images"] or any(v.image_id is not None for v in variants):
        blockers.append("media_publication_not_supported_in_v1")
    if not variants or len(variants) > 100:
        blockers.append("variant_count_out_of_range")
    skus = set()
    for v in variants:
        if v.shop_id != product.shop_id:
            blockers.append("variant_shop_mismatch")
        if not v.sku or not v.sku.strip() or v.sku != v.sku.strip() or v.sku.casefold() in skus:
            blockers.append("unique_nonempty_skus_required")
        else:
            skus.add(v.sku.casefold())
        if v.price is None or not v.price.is_finite() or v.price <= 0 or v.price > Decimal("9999999999.99"):
            blockers.append("positive_finite_prices_required")
        if type(v.qty) is not int or not 0 <= v.qty <= 2147483647:
            blockers.append("invalid_inventory")
    # The application has only generic list configuration. Its engine semantics
    # remain operator-attested, never inferred from a nonempty rule or default.
    for section in ("shipping", "tax"):
        rules = config.get(section)
        if not isinstance(rules, list) or not rules or any(not isinstance(r, dict) or not r for r in rules):
            blockers.append(section + "_configuration_required")
    allowed = {
        "source_currency_unverifiable",
        "inventory_semantics",
        "fulfillment_semantics",
        "shipping_semantics",
        "tax_semantics",
        "external_images",
        "source_publication",
        "unsupported_fields",
        "market_semantics",
        "translation_semantics",
        "collection_semantics",
        "plugin_semantics",
    }
    if set(policy["review_fields"]) - allowed:
        blockers.append("unhandled_policy_category")
    return sorted(set(blockers))


def _evidence(value, variants, snapshot, policy):
    required = {
        "scope",
        "observed_at",
        "currency",
        "inventory",
        "fulfillment",
        "shipping",
        "tax",
        "content",
        "resolutions",
    }
    try:
        if type(value) is not dict or set(value) != required or len(canonical(value).encode()) > 32768:
            raise ValueError
        if value["scope"] != "catalog-only-no-checkout":
            raise ValueError
        observed = datetime.fromisoformat(value["observed_at"].replace("Z", "+00:00"))
        if observed.tzinfo is None:
            raise ValueError
        observed = observed.astimezone(UTC).replace(tzinfo=None)
        if not now() - MAX_EVIDENCE_AGE <= observed <= now():
            raise ValueError
        sections = {
            "currency": {"code", "reference"},
            "inventory": {"mode", "quantities", "reference"},
            "fulfillment": {"mode", "reference"},
            "shipping": {"config_digest", "reference"},
            "tax": {"config_digest", "reference"},
            "content": {"reference"},
        }
        for key, keys in sections.items():
            if type(value[key]) is not dict or set(value[key]) != keys:
                raise ValueError
        if value["currency"]["code"] != snapshot["setting"]["currency"]:
            raise ValueError
        if value["inventory"]["mode"] != "single-location-no-backorders":
            raise ValueError
        quantities = value["inventory"]["quantities"]
        if type(quantities) is not list or len(quantities) != len(variants):
            raise ValueError
        actual = {v.id: v.qty for v in variants}
        seen = set()
        for q in quantities:
            if (
                type(q) is not dict
                or set(q) != {"variant_id", "available"}
                or type(q["variant_id"]) is not int
                or type(q["available"]) is not int
                or q["variant_id"] in seen
                or q["variant_id"] not in actual
                or actual[q["variant_id"]] != q["available"]
            ):
                raise ValueError
            seen.add(q["variant_id"])
        if value["fulfillment"]["mode"] != "manual":
            raise ValueError
        for key in ("shipping", "tax"):
            if value[key]["config_digest"] != snapshot["setting"][key + "_digest"]:
                raise ValueError
        resolutions = value["resolutions"]
        if type(resolutions) is not list or len(resolutions) != len(policy["review_fields"]):
            raise ValueError
        seen = set()
        for item in resolutions:
            if type(item) is not dict or set(item) != {"category", "disposition", "reference"}:
                raise ValueError
            category = item["category"]
            if category not in policy["review_fields"] or category in seen:
                raise ValueError
            seen.add(category)
            excluded = {
                "external_images",
                "source_publication",
                "unsupported_fields",
                "market_semantics",
                "translation_semantics",
                "collection_semantics",
                "plugin_semantics",
            }
            expected = "excluded-from-catalog" if category in excluded else "verified-local-configuration"
            if item["disposition"] != expected:
                raise ValueError
        refs = [value[key]["reference"] for key in sections] + [r["reference"] for r in resolutions]
        if any(not isinstance(ref, str) or not _REFERENCE.fullmatch(ref) or "://" in ref for ref in refs):
            raise ValueError
    except (TypeError, ValueError, KeyError, AttributeError, OverflowError):
        reject("Evidence is incomplete, stale, or inconsistent with local data", 422)
    return value


def preview_publication(db, *, shop_id, product_id, account):
    require_publication_permission(db, account, shop_id, "review")
    _schema(db)
    product, variants, config, policy, snapshot = _load(db, shop_id, product_id)
    blockers = _blockers(product, variants, config, policy, snapshot)
    db.rollback()
    return {
        "product_id": product_id,
        "rules_version": RULES_VERSION,
        "snapshot": snapshot,
        "snapshot_digest": digest(snapshot),
        "blockers": blockers,
        "can_review": not blockers,
        "required_categories": sorted(policy["review_fields"]),
        "review_lifetime_seconds": 900,
        "evidence_authority": "operator-attestation-not-external-verification",
    }


def review_publication(db, *, shop_id, product_id, account, snapshot_digest, evidence):
    try:
        reviewer = require_publication_permission(db, account, shop_id, "review")
        _schema(db)
        product, variants, config, policy, snapshot = _load(db, shop_id, product_id)
        if digest(snapshot) != snapshot_digest:
            reject("Stale product/configuration snapshot; preview again")
        blockers = _blockers(product, variants, config, policy, snapshot)
        if blockers:
            reject({"message": "Not ready for review", "blockers": blockers})
        evidence = _evidence(evidence, variants, snapshot, policy)
        record = PublicationReview(
            id=str(uuid4()),
            shop_id=shop_id,
            product_id=product_id,
            reviewer_id=reviewer,
            rules_version=RULES_VERSION,
            snapshot_digest=snapshot_digest,
            evidence_digest=digest(evidence),
            snapshot_json=canonical(snapshot),
            evidence_json=canonical(evidence),
            expires_at=now() + REVIEW_LIFETIME,
        )
        db.add(record)
        db.commit()
        return {
            "review_id": record.id,
            "product_id": product_id,
            "snapshot_digest": snapshot_digest,
            "expires_at": record.expires_at.isoformat() + "Z",
            "rules_version": RULES_VERSION,
            "evidence_authority": "operator-attestation-not-external-verification",
        }
    except Exception:
        db.rollback()
        raise


def publish_product(db, *, shop_id, product_id, account, review_id, confirm_publish):
    try:
        if confirm_publish is not True:
            reject("Explicit confirm_publish=true required", 422)
        if not isinstance(review_id, str) or not re.fullmatch(r"[0-9a-f-]{36}", review_id):
            reject("Valid review_id required", 422)
        publisher = require_publication_permission(db, account, shop_id, "publish")
        _schema(db)
        product, variants, config, policy, snapshot = _load(db, shop_id, product_id)
        reviews = locked(
            db,
            select(PublicationReview).where(
                PublicationReview.id == review_id,
                PublicationReview.shop_id == shop_id,
                PublicationReview.product_id == product_id,
            ),
        )
        if not reviews:
            reject("Review not found", 404)
        review = reviews[0]
        if review.reviewer_id == publisher:
            reject("Reviewer and publisher must be different accounts", 403)
        # Reviewer's live grant must still be valid, even if no old JWT is reused.
        require_publication_permission(db, {"account_id": review.reviewer_id, "shop_ids": [shop_id]}, shop_id, "review")
        if review.rules_version != RULES_VERSION or review.expires_at <= now():
            reject("Review expired or rules changed")
        try:
            recorded_snapshot = json.loads(review.snapshot_json)
            recorded_evidence = json.loads(review.evidence_json)
            if (
                digest(recorded_snapshot) != review.snapshot_digest
                or digest(recorded_evidence) != review.evidence_digest
            ):
                raise ValueError
        except (ValueError, TypeError):
            reject("Review audit integrity mismatch")
        events = locked(db, select(PublicationEvent).where(PublicationEvent.review_id == review_id))
        comparison = json.loads(canonical(snapshot))
        if events:
            event = events[0]
            if (
                event.kind != "publish"
                or event.product_id != product_id
                or event.shop_id != shop_id
                or product.status != 1
                or canonical(snapshot) != event.snapshot_json
            ):
                reject("Published state changed; historical confirmation cannot republish")
            db.rollback()
            return {"product_id": product_id, "status": 1, "event_id": event.id, "replayed": True}
        if digest(comparison) != review.snapshot_digest:
            reject("Product, source, or configuration changed; new review required")
        if _blockers(product, variants, config, policy, snapshot):
            reject("Publication checks no longer pass")
        _evidence(recorded_evidence, variants, snapshot, policy)
        product.status = 1
        bump_epoch(db, shop_id)
        db.flush()
        # The changed generation also invalidates other outstanding shop reviews.
        after = {**snapshot, "product": row_values(product), "epoch": epoch_value(db, shop_id)}
        event = PublicationEvent(
            id=str(uuid4()),
            review_id=review.id,
            shop_id=shop_id,
            product_id=product_id,
            actor_id=publisher,
            kind="publish",
            snapshot_json=canonical(after),
        )
        db.add(event)
        db.commit()
        return {"product_id": product_id, "status": 1, "event_id": event.id, "replayed": False}
    except Exception:
        db.rollback()
        raise


def withdraw_product(db, *, shop_id, product_id, account, publish_event_id, reason_reference, confirm_withdraw):
    """Fail-safe takedown: no valid content/configuration attestation is needed."""
    try:
        if confirm_withdraw is not True or type(product_id) is not int or product_id <= 0:
            reject("Explicit withdrawal and positive product_id required", 422)
        if (
            not isinstance(reason_reference, str)
            or not _REFERENCE.fullmatch(reason_reference)
            or "://" in reason_reference
        ):
            reject("Bounded reason reference required (not a URL or secret)", 422)
        if not isinstance(publish_event_id, str) or not re.fullmatch(r"[0-9a-f-]{36}", publish_event_id):
            reject("Valid publish_event_id required", 422)
        actor = require_publication_permission(db, account, shop_id, "withdraw")
        _schema(db)
        products = locked(db, select(Product).where(Product.id == product_id, Product.shop_id == shop_id))
        if not products:
            reject("Product not found", 404)
        product = products[0]
        events = locked(
            db,
            select(PublicationEvent).where(
                PublicationEvent.shop_id == shop_id, PublicationEvent.product_id == product_id
            ),
        )
        try:
            publishes = [(json.loads(e.snapshot_json)["epoch"], e) for e in events if e.kind == "publish"]
            if not publishes or any(type(generation) is not int for generation, _ in publishes):
                raise ValueError
            latest = max(publishes, key=lambda pair: pair[0])[1]
            if latest.id != publish_event_id:
                reject("Stale publication event; inspect current audit before withdrawal")
            for event in events:
                if event.kind != "withdraw":
                    continue
                record = json.loads(event.snapshot_json)
                if record["publication_event_id"] == publish_event_id:
                    if (
                        record["reason_reference"] != reason_reference
                        or product.status != 2
                        or record["after"] != row_values(product)
                        or record["epoch"] != epoch_value(db, shop_id)
                    ):
                        reject("Withdrawal replay no longer matches current state")
                    db.rollback()
                    return {"product_id": product_id, "status": 2, "event_id": event.id, "replayed": True}
        except (TypeError, ValueError, KeyError):
            reject("Publication audit is invalid; do not guess withdrawal provenance")
        if product.status != 1:
            reject("Product is not currently published")
        before = row_values(product)
        product.status = 2
        bump_epoch(db, shop_id)
        db.flush()
        event = PublicationEvent(
            id=str(uuid4()),
            review_id=None,
            shop_id=shop_id,
            product_id=product_id,
            actor_id=actor,
            kind="withdraw",
            snapshot_json=canonical(
                {
                    "publication_event_id": publish_event_id,
                    "reason_reference": reason_reference,
                    "before": before,
                    "after": row_values(product),
                    "epoch": epoch_value(db, shop_id),
                    "scope": "catalog-only-no-checkout",
                }
            ),
        )
        db.add(event)
        db.commit()
        return {"product_id": product_id, "status": 2, "event_id": event.id, "replayed": False}
    except Exception:
        db.rollback()
        raise


def publication_audit(db, *, shop_id, product_id, account, limit=50, offset=0):
    try:
        require_publication_permission(db, account, shop_id, "read")
        _schema(db)
        if type(product_id) is not int or product_id <= 0:
            reject("Positive product_id required", 422)
        if type(limit) is not int or not 1 <= limit <= 100 or type(offset) is not int or offset < 0:
            reject("Bounded audit pagination required", 422)
        product = db.scalar(select(Product).where(Product.id == product_id, Product.shop_id == shop_id))
        if product is None:
            reject("Product not found", 404)
        events = db.scalars(
            select(PublicationEvent)
            .where(PublicationEvent.shop_id == shop_id, PublicationEvent.product_id == product_id)
            .order_by(PublicationEvent.created_at, PublicationEvent.id)
            .offset(offset)
            .limit(limit + 1)
        ).all()
        reviews = db.scalars(
            select(PublicationReview)
            .where(PublicationReview.shop_id == shop_id, PublicationReview.product_id == product_id)
            .order_by(PublicationReview.created_at, PublicationReview.id)
            .offset(offset)
            .limit(limit + 1)
        ).all()
        result = {
            "product_id": product_id,
            "status": product.status,
            "events": [row_values(e) for e in events[:limit]],
            "reviews": [row_values(r) for r in reviews[:limit]],
            "events_next_offset": offset + limit if len(events) > limit else None,
            "reviews_next_offset": offset + limit if len(reviews) > limit else None,
            "scope": "catalog-only-no-checkout",
            "evidence_authority": "operator-attestation-not-external-verification",
        }
        db.rollback()
        return result
    except Exception:
        db.rollback()
        raise
