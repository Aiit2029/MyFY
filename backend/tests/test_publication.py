"""Catalog-only attestations against conftest-created isolated databases."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import select, update
from test_order import _h, client
from test_product_import import export_csv

from app.core.security import create_access_token, persist_access_token
from app.db.session import SessionLocal, engine
from app.models import (
    ManagerAccount,
    ManagerRole,
    Product,
    ProductImportSource,
    ProductVariant,
    PublicationEvent,
    PublicationReview,
    Shop,
    ShopSetting,
)
from app.services import publication as svc

PREFIX = "/apimanager/api/product/publication/"
EXCLUDED = {
    "external_images",
    "source_publication",
    "unsupported_fields",
    "market_semantics",
    "translation_semantics",
    "collection_semantics",
    "plugin_semantics",
}


@pytest.fixture
def ready():
    # Each case owns a fresh shop, rules, actors, and import source. No shared shop resets.
    with SessionLocal() as db:
        shop = Shop(name="Publication test " + uuid4().hex)
        db.add(shop)
        db.flush()
        sid = shop.id
        config = {
            "shipping": [{"mode": "manual-catalog", "reference": "synthetic-shipping"}],
            "tax": [{"mode": "operator-defined", "reference": "synthetic-tax"}],
        }
        db.add(ShopSetting(shop_id=sid, site_name="Isolated", currency="USD", system_config=json.dumps(config)))
        accounts, tokens = {}, {}
        for actor in ("reviewer", "publisher", "reader", "none"):
            actions = {
                "reviewer": ["review", "read"],
                "publisher": ["publish", "withdraw", "read"],
                "reader": ["read"],
                "none": [],
            }[actor]
            role = ManagerRole(
                name=actor + uuid4().hex,
                permissions=json.dumps({"shop_ids": [sid], "publication": {a: [sid] for a in actions}}),
            )
            db.add(role)
            db.flush()
            account = ManagerAccount(
                username=actor + uuid4().hex, password_hash="not-a-login-fixture", role_id=role.id, status=1
            )
            db.add(account)
            db.flush()
            accounts[actor] = {"account_id": account.id, "shop_ids": [sid], "role_id": role.id}
        db.commit()
        for actor, account in accounts.items():
            token = create_access_token(account["account_id"], [sid])
            persist_access_token(db, account["account_id"], token)
            tokens[actor] = token
    # Use real import API; do not synthesize evidence of the import contract.
    raw = export_csv()
    data = {"source_store": "publication-test", "currency": "USD"}
    response = client.post(
        "/apimanager/api/product/import/shopify/preview",
        params={"shop_id": sid},
        data=data,
        files={"file": ("synthetic.csv", raw)},
        headers=_h(tokens["reviewer"]),
    )
    assert response.status_code == 200, response.text
    data.update(confirmation_digest=response.json()["data"]["confirmation_digest"], accept_warnings="true")
    response = client.post(
        "/apimanager/api/product/import/shopify/commit",
        params={"shop_id": sid},
        data=data,
        files={"file": ("synthetic.csv", raw)},
        headers=_h(tokens["reviewer"]),
    )
    assert response.status_code == 200, response.text
    pid = response.json()["data"]["products"][0]["product_id"]
    # Existing draft editing API explicitly configures local tracking and taxable mode.
    r = client.post(
        "/apimanager/api/product/manage/save",
        params={"shop_id": sid},
        json={"product": {"id": pid, "inventory_police": 1, "is_tax": 1}},
        headers=_h(tokens["reviewer"]),
    )
    assert r.status_code == 200, r.text
    return {"shop": sid, "product": pid, "accounts": accounts, "tokens": tokens}


def call(case, action, actor="reviewer", **payload):
    return client.post(
        PREFIX + action,
        params={"shop_id": case["shop"]},
        json={"product_id": case["product"], **payload},
        headers=_h(case["tokens"][actor]),
    )


def make_evidence(plan):
    snap = plan["snapshot"]
    return {
        "scope": "catalog-only-no-checkout",
        "observed_at": datetime.now(UTC).isoformat(),
        "currency": {"code": snap["setting"]["currency"], "reference": "synthetic-currency"},
        "inventory": {
            "mode": "single-location-no-backorders",
            "reference": "synthetic-stock",
            "quantities": [{"variant_id": v["id"], "available": v["qty"]} for v in snap["variants"]],
        },
        "fulfillment": {"mode": "manual", "reference": "synthetic-fulfillment"},
        "shipping": {"config_digest": snap["setting"]["shipping_digest"], "reference": "synthetic-shipping"},
        "tax": {"config_digest": snap["setting"]["tax_digest"], "reference": "synthetic-tax"},
        "content": {"reference": "synthetic-content"},
        "resolutions": [
            {
                "category": category,
                "disposition": "excluded-from-catalog" if category in EXCLUDED else "verified-local-configuration",
                "reference": "synthetic-resolution",
            }
            for category in plan["required_categories"]
        ],
    }


def reviewed(case):
    r = call(case, "preview")
    assert r.status_code == 200, r.text
    plan = r.json()["data"]
    assert plan["blockers"] == [] and plan["can_review"], plan
    r = call(case, "review", snapshot_digest=plan["snapshot_digest"], evidence=make_evidence(plan))
    assert r.status_code == 200, r.text
    return r.json()["data"]


def published(case, review=None):
    review = review or reviewed(case)
    r = call(case, "publish", "publisher", review_id=review["review_id"], confirm_publish=True)
    assert r.status_code == 200, r.text
    return r.json()["data"]


def test_full_lifecycle_permissions_audit_and_replay(ready):
    assert call(ready, "preview", "none").status_code == 403
    review = reviewed(ready)
    assert call(ready, "publish", "reviewer", review_id=review["review_id"], confirm_publish=True).status_code == 403
    result = published(ready, review)
    assert result["status"] == 1 and result["replayed"] is False
    assert published(ready, review)["replayed"] is True
    audit = call(ready, "audit", "reader").json()["data"]
    assert len(audit["events"]) == len(audit["reviews"]) == 1
    assert audit["scope"] == "catalog-only-no-checkout"
    assert call(ready, "audit", "none").status_code == 403
    withdraw = call(
        ready,
        "withdraw",
        "publisher",
        publish_event_id=result["event_id"],
        reason_reference="case-withdraw-1",
        confirm_withdraw=True,
    )
    assert withdraw.status_code == 200, withdraw.text
    assert withdraw.json()["data"]["status"] == 2
    again = call(
        ready,
        "withdraw",
        "publisher",
        publish_event_id=result["event_id"],
        reason_reference="case-withdraw-1",
        confirm_withdraw=True,
    )
    assert again.status_code == 200 and again.json()["data"]["replayed"]
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409
    fresh_result = published(ready)
    assert (
        call(
            ready,
            "withdraw",
            "publisher",
            publish_event_id=result["event_id"],
            reason_reference="case-withdraw-1",
            confirm_withdraw=True,
        ).status_code
        == 409
    )
    assert fresh_result["event_id"] != result["event_id"]


@pytest.mark.parametrize(
    "mutation",
    [
        "missing",
        "extra",
        "wrong-scope",
        "future",
        "old",
        "naive",
        "currency",
        "quantity",
        "boolean-quantity",
        "missing-quantity",
        "backorders",
        "fulfillment",
        "shipping",
        "tax",
        "resolution",
        "missing-resolution",
        "url-reference",
        "oversize",
        "bad-type",
        "nan",
    ],
)
def test_evidence_rejection_is_atomic(ready, mutation):
    plan = call(ready, "preview").json()["data"]
    evidence = make_evidence(plan)
    if mutation == "missing":
        evidence.pop("scope")
    elif mutation == "extra":
        evidence["override"] = True
    elif mutation == "wrong-scope":
        evidence["scope"] = "checkout-approved"
    elif mutation == "future":
        evidence["observed_at"] = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    elif mutation == "old":
        evidence["observed_at"] = (datetime.now(UTC) - timedelta(days=2)).isoformat()
    elif mutation == "naive":
        evidence["observed_at"] = datetime.now().isoformat()
    elif mutation == "currency":
        evidence["currency"]["code"] = "EUR"
    elif mutation == "quantity":
        evidence["inventory"]["quantities"][0]["available"] += 1
    elif mutation == "boolean-quantity":
        evidence["inventory"]["quantities"][0]["available"] = True
    elif mutation == "missing-quantity":
        evidence["inventory"]["quantities"] = []
    elif mutation == "backorders":
        evidence["inventory"]["mode"] = "allow-backorders"
    elif mutation == "fulfillment":
        evidence["fulfillment"]["mode"] = "automated"
    elif mutation in ("shipping", "tax"):
        evidence[mutation]["config_digest"] = "0" * 64
    elif mutation == "resolution":
        evidence["resolutions"][0]["disposition"] = "ignore"
    elif mutation == "missing-resolution":
        evidence["resolutions"].pop()
    elif mutation == "url-reference":
        evidence["content"]["reference"] = "https://supplier.example/proof"
    elif mutation == "oversize":
        evidence["content"]["reference"] = "x" * 33000
    elif mutation == "bad-type":
        evidence["observed_at"] = []
    elif mutation == "nan":
        evidence["inventory"]["quantities"][0]["available"] = "NaN"
    r = call(ready, "review", snapshot_digest=plan["snapshot_digest"], evidence=evidence)
    assert r.status_code == 422, r.text
    with SessionLocal() as db:
        assert db.scalar(select(PublicationReview.id).where(PublicationReview.product_id == ready["product"])) is None
        assert db.get(Product, ready["product"]).status == 0


@pytest.mark.parametrize("section", ["product", "currency", "shipping", "tax", "source", "variant"])
def test_snapshot_change_invalidates_review(ready, section):
    review = reviewed(ready)
    with SessionLocal() as db:
        pid, sid = ready["product"], ready["shop"]
        if section == "product":
            db.get(Product, pid).title = "changed"
        elif section == "currency":
            db.scalar(select(ShopSetting).where(ShopSetting.shop_id == sid)).currency = "EUR"
        elif section in ("shipping", "tax"):
            setting = db.scalar(select(ShopSetting).where(ShopSetting.shop_id == sid))
            cfg = json.loads(setting.system_config)
            cfg[section] = [{"new": "rule"}]
            setting.system_config = json.dumps(cfg)
        elif section == "source":
            source = db.scalar(select(ProductImportSource).where(ProductImportSource.product_id == pid))
            value = json.loads(source.manifest_json)
            value["source_status"] = "changed"
            source.manifest_json = json.dumps(value)
        else:
            db.scalar(select(ProductVariant).where(ProductVariant.product_id == pid)).qty += 1
        db.commit()
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409


def test_supported_edit_then_restore_invalidates_even_same_timestamp(ready):
    review = reviewed(ready)
    with SessionLocal() as db:
        original = db.get(Product, ready["product"]).title
    for title in ("temporary", original):
        r = client.post(
            "/apimanager/api/product/manage/save",
            params={"shop_id": ready["shop"]},
            headers=_h(ready["tokens"]["reviewer"]),
            json={"product": {"id": ready["product"], "title": title}},
        )
        assert r.status_code == 200, r.text
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409


@pytest.mark.parametrize("actor", ["reviewer", "publisher"])
def test_live_grant_revocation(ready, actor):
    review = reviewed(ready)
    with SessionLocal() as db:
        role = db.get(ManagerRole, ready["accounts"][actor]["role_id"])
        role.permissions = json.dumps({"shop_ids": [ready["shop"]], "publication": {}})
        db.commit()
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 403


def test_same_account_even_if_granted_both_denied(ready):
    review = reviewed(ready)
    with SessionLocal() as db:
        role = db.get(ManagerRole, ready["accounts"]["reviewer"]["role_id"])
        value = json.loads(role.permissions)
        value["publication"]["publish"] = [ready["shop"]]
        role.permissions = json.dumps(value)
        db.commit()
    assert call(ready, "publish", review_id=review["review_id"], confirm_publish=True).status_code == 403


def test_expired_and_tampered_review(ready, monkeypatch):
    review = reviewed(ready)
    normal = svc.now
    monkeypatch.setattr(svc, "now", lambda: normal() + timedelta(minutes=16))
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409
    monkeypatch.setattr(svc, "now", normal)
    with SessionLocal() as db:
        db.execute(
            update(PublicationReview).where(PublicationReview.id == review["review_id"]).values(evidence_json="{}")
        )
        db.commit()
    assert call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True).status_code == 409


def test_published_mutation_and_rules_blocked_until_withdraw(ready):
    result = published(ready)
    r = client.post(
        "/apimanager/api/product/manage/save",
        params={"shop_id": ready["shop"]},
        headers=_h(ready["tokens"]["reviewer"]),
        json={"product": {"id": ready["product"], "status": 2}},
    )
    assert r.status_code == 409
    r = client.post(
        "/apimanager/api/system/basic/set",
        params={"shop_id": ready["shop"]},
        headers=_h(ready["tokens"]["reviewer"]),
        json={"currency": "EUR"},
    )
    assert r.status_code == 409, r.text
    assert (
        call(
            ready,
            "withdraw",
            "publisher",
            publish_event_id=result["event_id"],
            reason_reference="rules-update",
            confirm_withdraw=True,
        ).status_code
        == 200
    )
    r = client.post(
        "/apimanager/api/system/basic/set",
        params={"shop_id": ready["shop"]},
        headers=_h(ready["tokens"]["reviewer"]),
        json={"currency": "EUR"},
    )
    assert r.status_code == 200, r.text


def test_audit_records_orm_immutable(ready):
    review = reviewed(ready)
    result = published(ready, review)
    for model, ident in ((PublicationReview, review["review_id"]), (PublicationEvent, result["event_id"])):
        with SessionLocal() as db:
            record = db.get(model, ident)
            db.delete(record)
            with pytest.raises(ValueError, match="immutable"):
                db.commit()
            db.rollback()


def test_mysql_concurrent_publish_exactly_one_event(ready):
    if engine.dialect.name != "mysql":
        pytest.skip("MySQL row locks required")
    review = reviewed(ready)
    barrier = Barrier(2)

    def publish_one(_):
        barrier.wait(timeout=10)
        return call(ready, "publish", "publisher", review_id=review["review_id"], confirm_publish=True)

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(publish_one, range(2)))
    assert all(r.status_code == 200 for r in responses), [r.text for r in responses]
    assert sorted(r.json()["data"]["replayed"] for r in responses) == [False, True]
    with SessionLocal() as db:
        assert (
            len(db.scalars(select(PublicationEvent).where(PublicationEvent.product_id == ready["product"])).all()) == 1
        )
