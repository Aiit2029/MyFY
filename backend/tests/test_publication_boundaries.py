"""Publication blocking and repeatable-read regressions on isolated fixtures."""

import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from test_order import _h, client
from test_publication import call, make_evidence, published, reviewed
from test_publication import ready as ready

from app.api.v1.endpoints import product as product_api
from app.api.v1.endpoints import system as system_api
from app.db.session import SessionLocal, engine
from app.models import (
    ManagerRole,
    Product,
    ProductImportSource,
    ProductVariant,
    PublicationEvent,
    PublicationReview,
    ShopSetting,
)
from app.services import publication as svc


def save_product(case, **changes):
    return client.post(
        "/apimanager/api/product/manage/save",
        params={"shop_id": case["shop"]},
        json={"product": {"id": case["product"], **changes}},
        headers=_h(case["tokens"]["reviewer"]),
    )


@pytest.mark.parametrize(
    "field,value,blocker",
    [
        ("title", "", "title_and_safe_description_required"),
        ("body_html", "<script>bad()</script>", "description_not_safe_normalized_html"),
        ("inventory_police", 2, "explicit_inventory_tracking_required"),
        ("is_tax", 9, "explicit_tax_mode_required"),
    ],
)
def test_local_product_requirements(ready, field, value, blocker):
    assert save_product(ready, **{field: value}).status_code == 200
    response = call(ready, "preview")
    assert response.status_code == 200, response.text
    plan = response.json()["data"]
    assert blocker in plan["blockers"] and not plan["can_review"]
    assert (
        call(ready, "review", snapshot_digest=plan["snapshot_digest"], evidence=make_evidence(plan)).status_code == 409
    )


@pytest.mark.parametrize(
    "mutation,blocker",
    [
        ("duplicate_sku", "sku_conflict_in_shop"),
        ("empty_sku", "unique_nonempty_skus_required"),
        ("zero_price", "positive_finite_prices_required"),
        ("negative_qty", "invalid_inventory"),
        ("media", "media_publication_not_supported_in_v1"),
        ("shipping", "shipping_configuration_required"),
        ("tax", "tax_configuration_required"),
    ],
)
def test_variant_rules_and_media_fail_closed(ready, mutation, blocker):
    with SessionLocal() as db:
        variant = db.scalar(select(ProductVariant).where(ProductVariant.product_id == ready["product"]))
        if mutation == "duplicate_sku":
            other = Product(shop_id=ready["shop"], title="Other synthetic item")
            db.add(other)
            db.flush()
            db.add(ProductVariant(shop_id=ready["shop"], product_id=other.id, sku=variant.sku.upper()))
        elif mutation == "empty_sku":
            variant.sku = ""
        elif mutation == "zero_price":
            variant.price = 0
        elif mutation == "negative_qty":
            variant.qty = -1
        elif mutation == "media":
            variant.image_id = 123456
        else:
            setting = db.scalar(select(ShopSetting).where(ShopSetting.shop_id == ready["shop"]))
            cfg = json.loads(setting.system_config)
            cfg[mutation] = []
            setting.system_config = json.dumps(cfg)
        db.commit()
    plan = call(ready, "preview").json()["data"]
    assert blocker in plan["blockers"] and not plan["can_review"]


@pytest.mark.parametrize("bad_policy", [None, [], {}, {"version": 1, "hard_blocks": ["bad"]}])
def test_corrupt_source_prevents_review(ready, bad_policy):
    with SessionLocal() as db:
        source = db.scalar(select(ProductImportSource).where(ProductImportSource.product_id == ready["product"]))
        manifest = json.loads(source.manifest_json)
        manifest["import_policy"] = bad_policy
        source.manifest_json = json.dumps(manifest)
        db.commit()
    assert call(ready, "preview").status_code == 409


@pytest.mark.parametrize("bad_grant", [None, [], {}, [True], [0], [-1], ["1"]])
def test_live_permission_denies_malformed_grants(ready, bad_grant):
    with SessionLocal() as db:
        role = db.get(ManagerRole, ready["accounts"]["reviewer"]["role_id"])
        role.permissions = json.dumps({"shop_ids": [ready["shop"]], "publication": {"review": bad_grant}})
        db.commit()
    assert call(ready, "preview").status_code == 403


def test_cross_shop_product_identity_rejected(ready):
    with SessionLocal() as db:
        other = Product(shop_id=1, title="Foreign product")
        db.add(other)
        db.commit()
        other_id = other.id
    original = ready["product"]
    ready["product"] = other_id
    try:
        assert call(ready, "preview").status_code == 404
        assert call(ready, "audit", "reader").status_code == 404
    finally:
        ready["product"] = original


@pytest.mark.parametrize("section", ["shipping", "tax", "search", "payment"])
def test_config_change_and_restore_invalidates_review(ready, section):
    review = reviewed(ready)
    path = "/apimanager/api/system/" + section + "/save"
    original = (
        [{"mode": "manual-catalog", "reference": "synthetic-shipping"}]
        if section == "shipping"
        else [{"mode": "operator-defined", "reference": "synthetic-tax"}]
        if section == "tax"
        else []
    )
    for value in ([{"test": "changed"}], original):
        response = client.post(
            path,
            params={"shop_id": ready["shop"]},
            headers=_h(ready["tokens"]["reviewer"]),
            json={"list": value} if section != "search" else {"test": value},
        )
        assert response.status_code == 200, response.text
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409


def test_published_images_and_rules_reject_mutation(ready, monkeypatch):
    published(ready)
    r = client.post(
        "/apimanager/api/product/import/images/preview",
        params={"shop_id": ready["shop"]},
        headers=_h(ready["tokens"]["reviewer"]),
        json={"product_id": ready["product"]},
    )
    assert r.status_code == 409
    for section in ("shipping", "tax", "search", "payment"):
        response = client.post(
            "/apimanager/api/system/" + section + "/save",
            params={"shop_id": ready["shop"]},
            headers=_h(ready["tokens"]["reviewer"]),
            json={"list": []},
        )
        assert response.status_code == 409, response.text


def test_withdrawal_does_not_depend_on_good_configuration(ready):
    result = published(ready)
    with SessionLocal() as db:
        setting = db.scalar(select(ShopSetting).where(ShopSetting.shop_id == ready["shop"]))
        setting.system_config = "{broken"
        db.commit()
    withdrawn = call(
        ready,
        "withdraw",
        "publisher",
        publish_event_id=result["event_id"],
        reason_reference="emergency-config",
        confirm_withdraw=True,
    )
    assert withdrawn.status_code == 200, withdrawn.text
    with SessionLocal() as db:
        assert db.get(Product, ready["product"]).status == 2


def test_review_and_event_updates_are_immutable(ready):
    review = reviewed(ready)
    event = published(ready, review)
    with SessionLocal() as db:
        record = db.get(PublicationReview, review["review_id"])
        record.rules_version = "changed"
        with pytest.raises(ValueError, match="immutable"):
            db.commit()
        db.rollback()
        record = db.get(PublicationEvent, event["event_id"])
        record.kind = "changed"
        with pytest.raises(ValueError, match="immutable"):
            db.commit()
        db.rollback()


def test_missing_schema_fail_closed(tmp_path):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session

    empty = create_engine("sqlite:///" + (tmp_path / "unsupported.sqlite").as_posix())
    try:
        with Session(empty) as db, pytest.raises(HTTPException) as error:
            svc._schema(db)
        assert error.value.status_code == 503
    finally:
        empty.dispose()


def test_mysql_stale_product_reader_cannot_modify_after_publish(ready):
    if engine.dialect.name != "mysql":
        pytest.skip("MySQL REPEATABLE READ required")
    review = reviewed(ready)
    with SessionLocal() as stale:
        stale.scalar(select(Product).where(Product.id == ready["product"]))
        published(ready, review)
        with pytest.raises(HTTPException) as error:
            product_api.product_save(
                shop_id=ready["shop"],
                payload={"product": {"id": ready["product"], "title": "bad"}},
                db=stale,
                account=ready["accounts"]["reviewer"],
            )
        assert error.value.status_code == 409
        stale.rollback()
    with SessionLocal() as db:
        assert db.get(Product, ready["product"]).title != "bad"


def test_mysql_config_writer_preserves_newer_sections(ready):
    if engine.dialect.name != "mysql":
        pytest.skip("MySQL REPEATABLE READ required")
    with SessionLocal() as stale:
        old = stale.scalar(select(ShopSetting).where(ShopSetting.shop_id == ready["shop"]))
        assert "concurrent" not in json.loads(old.system_config)
        with SessionLocal() as other:
            fresh = other.scalar(select(ShopSetting).where(ShopSetting.shop_id == ready["shop"]))
            cfg = json.loads(fresh.system_config)
            cfg["concurrent"] = {"value": "retained"}
            fresh.system_config = json.dumps(cfg)
            other.commit()
        system_api._write_section(stale, ready["shop"], "search", {"query": "new"})
    with SessionLocal() as db:
        config = json.loads(db.scalar(select(ShopSetting).where(ShopSetting.shop_id == ready["shop"])).system_config)
        assert config["concurrent"] == {"value": "retained"} and config["search"] == {"query": "new"}


def test_mysql_two_different_reviews_cannot_both_publish(ready):
    if engine.dialect.name != "mysql":
        pytest.skip("MySQL row locks required")
    reviews = [reviewed(ready), reviewed(ready)]
    barrier = Barrier(2)

    def run(review):
        barrier.wait(timeout=10)
        return call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, reviews))
    assert sorted(r.status_code for r in results) == [200, 409], [r.text for r in results]


def test_cannot_create_collision_with_published_sku(ready):
    published(ready)
    with SessionLocal() as db:
        sku = db.scalar(select(ProductVariant.sku).where(ProductVariant.product_id == ready["product"]))
    response = client.post(
        "/apimanager/api/product/manage/save",
        params={"shop_id": ready["shop"]},
        headers=_h(ready["tokens"]["reviewer"]),
        json={"product": {"title": "Duplicate"}, "variants": [{"sku": sku.upper(), "price": "1.00"}]},
    )
    assert response.status_code == 409
    with SessionLocal() as db:
        assert len(db.scalars(select(Product).where(Product.shop_id == ready["shop"])).all()) == 1


def test_evidence_extreme_timezone_rejected_not_server_error(ready):
    plan = call(ready, "preview").json()["data"]
    evidence = make_evidence(plan)
    evidence["observed_at"] = "0001-01-01T00:00:00+23:00"
    response = call(ready, "review", snapshot_digest=plan["snapshot_digest"], evidence=evidence)
    assert response.status_code == 422


@pytest.mark.parametrize("action,field", [("publish", "confirm_publish"), ("withdraw", "confirm_withdraw")])
@pytest.mark.parametrize("value", [False, 1, "true", None])
def test_explicit_confirmations_are_exact_booleans(ready, action, field, value):
    response = call(ready, action, "publisher", **{field: value})
    assert response.status_code == 422


@pytest.mark.parametrize("limit,offset", [(0, 0), (101, 0), (True, 0), (50, -1), (50, "0")])
def test_audit_pagination_is_bounded(ready, limit, offset):
    assert call(ready, "audit", "reader", limit=limit, offset=offset).status_code == 422


def test_audit_paginates_without_omitting_events(ready):
    first = published(ready)
    assert (
        call(
            ready,
            "withdraw",
            "publisher",
            publish_event_id=first["event_id"],
            reason_reference="page-test",
            confirm_withdraw=True,
        ).status_code
        == 200
    )
    page1 = call(ready, "audit", "reader", limit=1, offset=0).json()["data"]
    page2 = call(ready, "audit", "reader", limit=1, offset=page1["events_next_offset"]).json()["data"]
    assert page2["events_next_offset"] is None
    assert {page1["events"][0]["kind"], page2["events"][0]["kind"]} == {"publish", "withdraw"}
