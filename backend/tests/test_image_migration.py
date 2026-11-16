"""Image persistence only; downloader replaced with deterministic in-memory PNG."""

import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest
from PIL import Image
from sqlalchemy import event, select
from test_order import _h, _token, client

from app.core.config import settings
from app.db.session import SessionLocal, engine
from app.models import Product, ProductImage, ProductImageMigration, ProductImportSource, ProductVariant
from app.services import image_migration as service
from app.services.safe_image_fetch import SafeImageError

BASE = "/apimanager/api/product/import/images/"


def png():
    buf = io.BytesIO()
    Image.new("RGB", (4, 3), "blue").save(buf, format="PNG")
    content = buf.getvalue()
    return {
        "content": content,
        "mime": "image/png",
        "extension": "png",
        "width": 4,
        "height": 3,
        "sha256": hashlib.sha256(content).hexdigest(),
    }


@pytest.fixture
def catalog(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "media"))
    monkeypatch.setattr(settings, "image_migration_enabled", True)
    monkeypatch.setattr(settings, "image_migration_allowed_hosts", ("cdn.shopify.com",))
    calls = []

    def download(url, **kwargs):
        calls.append(url)
        return png()

    monkeypatch.setattr(service, "fetch_image", download)
    with SessionLocal() as db:
        product = Product(shop_id=1, title="synthetic image migration", status=0)
        db.add(product)
        db.flush()
        variant = ProductVariant(shop_id=1, product_id=product.id, position=1, sku="one")
        db.add(variant)
        manifest = {
            "variants": [{"position": 1, "sku": "one"}],
            "images": [
                {
                    "src": f"https://cdn.shopify.com/{uuid4().hex}.png",
                    "position": 1,
                    "alt": "Text",
                    "variant_position": None,
                }
            ],
        }
        manifest["images"].append({**manifest["images"][0], "variant_position": 1})
        source = ProductImportSource(
            shop_id=1,
            source_store="test",
            handle_hash=uuid4().hex,
            source_handle="image-product",
            product_id=product.id,
            file_digest="a" * 64,
            manifest_json=json.dumps(manifest),
        )
        db.add(source)
        db.commit()
        yield {
            "id": product.id,
            "manifest": manifest,
            "token": _token(),
            "calls": calls,
            "root": Path(settings.upload_dir),
            "source_pk": (1, "test", source.handle_hash),
        }


def request(action, catalog, **extra):
    return client.post(
        BASE + action, params={"shop_id": 1}, headers=_h(catalog["token"]), json={"product_id": catalog["id"], **extra}
    )


def pre(catalog):
    response = request("preview", catalog)
    assert response.status_code == 200, response.text
    return response.json()["data"]


def run(catalog, digest):
    return request("commit", catalog, confirmation_digest=digest, confirm_download=True)


def test_preview_no_fetch_commit_links_normalized_media_replay(catalog):
    plan = pre(catalog)
    assert plan["enabled"] and plan["total_images"] == 1 and len(plan["images"]) == 2
    assert catalog["calls"] == [] and not catalog["root"].exists()
    result = run(catalog, plan["confirmation_digest"])
    assert result.status_code == 200, result.text
    data = result.json()["data"]
    assert data["migrated_images"] == 1 and not data["replayed"]
    media_id = data["media_ids"][0]
    with SessionLocal() as db:
        gallery = db.scalar(select(ProductImage).where(ProductImage.product_id == catalog["id"]))
        variant = db.scalar(select(ProductVariant).where(ProductVariant.product_id == catalog["id"]))
        assert gallery.image_id == variant.image_id == media_id
    media = client.get(BASE + f"media/{media_id}", params={"shop_id": 1}, headers=_h(catalog["token"]))
    assert media.status_code == 200 and media.content == png()["content"]
    assert media.headers["x-content-type-options"] == "nosniff"
    assert run(catalog, plan["confirmation_digest"]).json()["data"]["replayed"]
    assert len(catalog["calls"]) == 1
    assert pre(catalog)["already_migrated"]


def test_disabled_and_confirmation_never_fetch(catalog, monkeypatch):
    plan = pre(catalog)
    assert request("commit", catalog, confirmation_digest=plan["confirmation_digest"]).status_code == 400
    assert run(catalog, "0" * 64).status_code == 409
    monkeypatch.setattr(settings, "image_migration_enabled", False)
    assert not pre(catalog)["enabled"]
    assert run(catalog, plan["confirmation_digest"]).status_code == 503
    assert catalog["calls"] == []


def test_partial_download_failure_rolls_back_all(catalog, monkeypatch):
    with SessionLocal() as db:
        source = db.get(ProductImportSource, catalog["source_pk"])
        manifest = json.loads(source.manifest_json)
        manifest["images"].append(
            {"src": "https://cdn.shopify.com/fail.png", "position": 2, "variant_position": None, "alt": ""}
        )
        source.manifest_json = json.dumps(manifest)
        db.commit()
    plan = pre(catalog)

    def fail(url, **kwargs):
        if "fail.png" in url:
            raise SafeImageError("synthetic failure")
        return png()

    monkeypatch.setattr(service, "fetch_image", fail)
    assert run(catalog, plan["confirmation_digest"]).status_code == 422
    assert not catalog["root"].exists()
    with SessionLocal() as db:
        assert db.get(ProductImageMigration, catalog["id"]) is None


def test_flush_failure_removes_only_created_files(catalog):
    plan = pre(catalog)
    catalog["root"].mkdir(parents=True)
    sentinel = catalog["root"] / "keep.txt"
    sentinel.write_text("untouched")

    def fail(mapper, connection, target):
        raise RuntimeError("synthetic flush failure")

    event.listen(ProductImageMigration, "before_insert", fail)
    try:
        with pytest.raises(RuntimeError, match="flush failure"):
            run(catalog, plan["confirmation_digest"])
    finally:
        event.remove(ProductImageMigration, "before_insert", fail)
    assert sentinel.read_text() == "untouched"
    assert list(catalog["root"].rglob("*.png")) == []
    with SessionLocal() as db:
        assert db.get(ProductImageMigration, catalog["id"]) is None


def test_source_drift_during_network_rejects_without_files(catalog, monkeypatch):
    plan = pre(catalog)

    def change(url, **kwargs):
        with SessionLocal() as db:
            source = db.get(ProductImportSource, catalog["source_pk"])
            manifest = json.loads(source.manifest_json)
            manifest["images"][0]["alt"] = "changed"
            source.manifest_json = json.dumps(manifest)
            db.commit()
        return png()

    monkeypatch.setattr(service, "fetch_image", change)
    assert run(catalog, plan["confirmation_digest"]).status_code == 409
    assert not catalog["root"].exists()


def test_manual_image_refuses_overwrite(catalog):
    with SessionLocal() as db:
        variant = db.scalar(select(ProductVariant).where(ProductVariant.product_id == catalog["id"]))
        variant.image_id = 99999
        db.commit()
    assert request("preview", catalog).status_code == 409
    assert catalog["calls"] == []


def test_batches_explicit_next_preview(catalog):
    with SessionLocal() as db:
        source = db.get(ProductImportSource, catalog["source_pk"])
        manifest = json.loads(source.manifest_json)
        manifest["images"] = [
            {"src": f"https://cdn.shopify.com/{i}.png", "position": i + 1, "variant_position": None, "alt": ""}
            for i in range(10)
        ]
        source.manifest_json = json.dumps(manifest)
        db.commit()
    first = pre(catalog)
    assert len(first["images"]) == 8 and first["remaining_images"] == 10
    assert run(catalog, first["confirmation_digest"]).json()["data"]["migrated_images"] == 8
    second = pre(catalog)
    assert len(second["images"]) == 2 and second["remaining_images"] == 2
    assert run(catalog, first["confirmation_digest"]).json()["data"]["replayed"]
    assert run(catalog, second["confirmation_digest"]).json()["data"]["migrated_images"] == 2
    assert pre(catalog)["already_migrated"]


def test_mysql_concurrent_same_image_confirmation(catalog, monkeypatch):
    if engine.dialect.name != "mysql":
        pytest.skip("Requires real MySQL row locks")
    plan = pre(catalog)
    barrier = Barrier(2)

    def fetch(url, **kwargs):
        barrier.wait(timeout=10)
        return png()

    monkeypatch.setattr(service, "fetch_image", fetch)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: run(catalog, plan["confirmation_digest"]), range(2)))
    assert all(r.status_code == 200 for r in responses), [r.text for r in responses]
    assert sorted(r.json()["data"]["replayed"] for r in responses) == [False, True]
    assert len(list(catalog["root"].rglob("*.png"))) == 1


def test_receipt_or_file_drift_fails_closed(catalog):
    plan = pre(catalog)
    assert run(catalog, plan["confirmation_digest"]).status_code == 200
    next(catalog["root"].rglob("*.png")).write_bytes(b"corrupted")
    assert request("preview", catalog).status_code == 409
    with SessionLocal() as db:
        receipt = db.get(ProductImageMigration, catalog["id"])
        receipt.state_json = "[]"
        db.commit()
    assert request("preview", catalog).status_code == 409


def test_concurrency_admission_has_no_side_effects(catalog):
    plan = pre(catalog)
    assert service._MIGRATION_SLOTS.acquire(False)
    assert service._MIGRATION_SLOTS.acquire(False)
    try:
        assert run(catalog, plan["confirmation_digest"]).status_code == 429
        assert catalog["calls"] == []
    finally:
        service._MIGRATION_SLOTS.release()
        service._MIGRATION_SLOTS.release()


def test_real_parser_manifest_import_to_image_migration(catalog):
    from test_shopify_csv import BASE as PRODUCT
    from test_shopify_csv import export

    content = export(
        {
            **PRODUCT,
            "Image Src": "https://cdn.shopify.com/image.png",
            "Variant Image": "https://cdn.shopify.com/image.png",
        }
    )
    fields = {"source_store": "chain-" + uuid4().hex, "currency": "USD", "source_format": "shopify"}

    def post(action, data):
        return client.post(
            "/apimanager/api/product/import/shopify/" + action,
            params={"shop_id": 1},
            headers=_h(catalog["token"]),
            data=data,
            files={"file": ("synthetic.csv", content, "text/csv")},
        )

    preview = post("preview", fields)
    assert preview.status_code == 200, preview.text
    assert preview.json()["data"]["can_commit"]
    fields.update(confirmation_digest=preview.json()["data"]["confirmation_digest"], accept_warnings="true")
    result = post("commit", fields)
    assert result.status_code == 200, result.text
    catalog["id"] = result.json()["data"]["products"][0]["product_id"]
    plan = pre(catalog)
    assert run(catalog, plan["confirmation_digest"]).status_code == 200
    assert pre(catalog)["already_migrated"]
