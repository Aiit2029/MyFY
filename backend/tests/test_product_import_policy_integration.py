"""Versioned policy through real HTTP/service flow; conftest's temporary DB only."""

import csv
import io
import json
import socket
from copy import deepcopy
from uuid import uuid4

import pytest
from sqlalchemy import select
from test_product_import import _token, commit, count_products, preview, request

from app.db.session import SessionLocal, engine
from app.models import Product, ProductImportBatch, ProductImportSource, ProductVariant
from app.services import product_import


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    create_connection, getaddrinfo = socket.create_connection, socket.getaddrinfo
    mysql = engine.dialect.name == "mysql"
    if mysql:
        assert engine.url.database.startswith("fecify_test_")
    allowed = (engine.url.host, engine.url.port or 3306) if mysql else None

    def guarded_connect(address, *args, **kwargs):
        if allowed is None or tuple(address) != allowed:
            raise AssertionError("Only the UUID-isolated MySQL connection is permitted")
        return create_connection(address, *args, **kwargs)

    def guarded_resolve(host, port, *args, **kwargs):
        if allowed is None or (host, port) != allowed:
            raise AssertionError("Import policy must not resolve external hosts")
        return getaddrinfo(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", guarded_connect)
    monkeypatch.setattr(socket, "getaddrinfo", guarded_resolve)


def source_csv(*, extra=None):
    row = {
        "Handle": "policy-" + uuid4().hex,
        "Title": "Policy synthetic shirt",
        "Variant Price": "12.34",
        "Variant SKU": "policy-sku-" + uuid4().hex,
    }
    row.update(extra or {})
    out = io.StringIO(newline="")
    writer = csv.DictWriter(out, fieldnames=list(row))
    writer.writeheader()
    writer.writerow(row)
    return out.getvalue().encode()


def test_warning_free_csv_still_requires_currency_review_and_explicit_acceptance():
    content, token = source_csv(), _token()
    plan = preview(content, token)
    assert plan["warnings"] == []
    policy = plan["policy"]
    assert policy["version"] == 1
    assert policy["hard_blocks"] == []
    assert policy["review_required"] is True
    assert policy["publication_blocked"] is True
    assert policy["review_fields"] == {"source_currency_unverifiable": 1}
    assert policy["accepted_fields"]["price"] == 1
    assert policy["accepted_fields"]["sku"] == 1
    assert plan["can_commit"] is True
    before = count_products()
    rejected = request("commit", content, token, confirmation_digest=plan["confirmation_digest"])
    assert rejected.status_code == 409 and "accept_warnings" in rejected.text
    assert count_products() == before


def test_policy_survives_commit_source_manifest_and_exact_replay():
    content = source_csv(
        extra={
            "Body (HTML)": "<p><b>Safe body</b></p>",
            "Variant Inventory Qty": "9",
            "Variant Fulfillment Service": "manual",
            "Variant Taxable": "true",
            "Image Src": "https://cdn.shopify.com/source.jpg",
            "Status": "active",
        }
    )
    token = _token()
    plan = preview(content, token)
    assert set(plan["policy"]["review_fields"]) >= {
        "source_currency_unverifiable",
        "inventory_semantics",
        "fulfillment_semantics",
        "tax_semantics",
        "source_publication",
        "external_images",
    }
    assert not plan["policy"]["hard_blocks"] and plan["can_commit"]
    assert "source_snapshots" not in plan and "source_snapshot" not in plan
    before = count_products()
    response = commit(content, token, plan["confirmation_digest"])
    assert response.status_code == 200, response.text
    result = response.json()["data"]
    assert result["policy"] == plan["policy"]
    assert result["images_downloaded"] == 0
    assert result["products"][0]["status"] == 0
    with SessionLocal() as db:
        product = db.get(Product, result["products"][0]["product_id"])
        assert product.status == 0
        variant = db.scalar(select(ProductVariant).where(ProductVariant.product_id == product.id))
        assert str(variant.price) == "12.34" and variant.qty == 9
        source = db.scalar(select(ProductImportSource).where(ProductImportSource.product_id == product.id))
        manifest = json.loads(source.manifest_json)
        assert manifest["import_policy"] == result["policy"]
        assert manifest["source_snapshot"]["file_digest"] == plan["digest"]
        headers = manifest["source_snapshot"]["headers"]
        cells = manifest["source_snapshot"]["rows"][0]["cells"]
        assert cells[headers.index("Variant Fulfillment Service")] == "manual"
        assert cells[headers.index("Variant Taxable")] == "true"
        assert "<b>" in cells[headers.index("Body (HTML)")]
        batch = db.get(ProductImportBatch, (1, "demo-shop", plan["digest"]))
        assert json.loads(batch.result_json)["policy"] == plan["policy"]
    again = commit(content, token, plan["confirmation_digest"])
    assert again.status_code == 200, again.text
    assert again.json()["data"] == {**result, "replayed": True}
    assert count_products() == before + 1
    repeated_plan = preview(content, token)
    assert repeated_plan["already_imported"] and repeated_plan["can_commit"]
    assert repeated_plan["policy"] == result["policy"]


def test_parser_errors_remain_hard_block_with_policy():
    token, content = _token(), source_csv(extra={"Variant Price": "NaN"})
    plan = request("preview", content, token).json()["data"]
    assert plan["errors"] and not plan["can_commit"]
    assert "parser_errors" in {item["category"] for item in plan["policy"]["hard_blocks"]}
    before = count_products()
    rejected = commit(content, token, plan["confirmation_digest"])
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["policy"]["hard_blocks"]
    assert count_products() == before


def test_existing_target_conflict_is_a_policy_hard_block():
    content, token = source_csv(), _token()
    first = preview(content, token)
    assert commit(content, token, first["confirmation_digest"]).status_code == 200
    changed = content.replace(b"12.34", b"13.45")
    plan = preview(changed, token)
    assert plan["conflicts"] and not plan["can_commit"]
    assert "conflicts" in {item["category"] for item in plan["policy"]["hard_blocks"]}
    assert plan["policy"]["accepted_fields"] == {}
    before = count_products()
    assert commit(changed, token, plan["confirmation_digest"]).status_code == 409
    assert count_products() == before


@pytest.mark.parametrize("change", ["version", "decisions"])
def test_confirmation_digest_binds_policy_version_and_decisions(monkeypatch, change):
    content, token = source_csv(), _token()
    plan = preview(content, token)
    evaluate = product_import.evaluate_import_policy

    def changed_policy(*args, **kwargs):
        policy = deepcopy(evaluate(*args, **kwargs))
        if change == "version":
            policy["version"] += 1
        else:
            policy["policy_decisions"][0]["count"] += 1
        return policy

    monkeypatch.setattr(product_import, "evaluate_import_policy", changed_policy)
    before = count_products()
    rejected = commit(content, token, plan["confirmation_digest"])
    assert rejected.status_code == 409 and "策略" in rejected.text
    assert count_products() == before
    assert preview(content, token)["confirmation_digest"] != plan["confirmation_digest"]


def test_confirmation_digest_binds_exact_source_snapshot(monkeypatch):
    content, token = source_csv(), _token()
    plan = preview(content, token)
    capture = product_import.capture_source_snapshots

    def changed_snapshot(*args, **kwargs):
        snapshots = capture(*args, **kwargs)
        next(iter(snapshots.values()))["rows"][0]["cells"][1] += " altered"
        return snapshots

    monkeypatch.setattr(product_import, "capture_source_snapshots", changed_snapshot)
    before = count_products()
    assert commit(content, token, plan["confirmation_digest"]).status_code == 409
    assert count_products() == before


@pytest.mark.parametrize("stored", ["{}", "[]", "not-json", '{"policy":null}'])
def test_legacy_or_damaged_receipt_never_fabricates_policy_or_reimports(stored):
    content, token = source_csv(), _token()
    plan = preview(content, token)
    assert commit(content, token, plan["confirmation_digest"]).status_code == 200
    with SessionLocal() as db:
        batch = db.get(ProductImportBatch, (1, "demo-shop", plan["digest"]))
        batch.result_json = stored
        db.commit()
    before = count_products()
    repeated = preview(content, token)
    assert repeated["already_imported"]
    assert repeated["can_commit"] is False
    assert repeated["replay_blocked_reason"]
    assert commit(content, token, repeated["confirmation_digest"]).status_code == 409
    assert count_products() == before


def test_policy_version_change_does_not_replay_as_new_acceptance(monkeypatch):
    content, token = source_csv(), _token()
    plan = preview(content, token)
    assert commit(content, token, plan["confirmation_digest"]).status_code == 200
    evaluate = product_import.evaluate_import_policy

    def changed(*args, **kwargs):
        policy = evaluate(*args, **kwargs)
        policy["version"] += 1
        return policy

    monkeypatch.setattr(product_import, "evaluate_import_policy", changed)
    again = preview(content, token)
    assert not again["can_commit"] and again["replay_blocked_reason"]
    before = count_products()
    assert commit(content, token, again["confirmation_digest"]).status_code == 409
    assert count_products() == before


def test_source_snapshot_identity_mismatch_fails_closed(monkeypatch):
    content, token = source_csv(), _token()
    monkeypatch.setattr(product_import, "capture_source_snapshots", lambda *args: {})
    before = count_products()
    response = request("preview", content, token)
    assert response.status_code == 422
    assert count_products() == before


def test_target_currency_mismatch_still_fails_without_conversion():
    content, token = source_csv(), _token()
    before = count_products()
    assert request("preview", content, token, currency="EUR").status_code == 409
    assert count_products() == before
