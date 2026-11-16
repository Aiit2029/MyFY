"""Tenant boundary regressions; conftest redirects DB/uploads before app imports."""
import asyncio
import inspect
from datetime import UTC, datetime, timedelta
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi import routing as fastapi_routing
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import select
from starlette.datastructures import Headers, UploadFile

from app.api.v1.endpoints import image, misc
from app.core.config import settings
from app.core.security import _hash_token, require_shop_access
from app.db.session import SessionLocal
from app.main import app
from app.models import (
    AccessToken,
    Collection,
    Coupon,
    Customer,
    ImageMedia,
    ManagerAccount,
    Product,
    ProductReview,
    Shop,
    ShopMenu,
    ShopMenuItem,
    ShopPage,
    ShopRedirect,
    ShopTheme,
)

client = TestClient(app)
PREFIX = settings.api_v1_prefix
# FastAPI 0.136+ preserves lazy included routers; older versions flatten them.
# Use its public context iterator when available so this matrix cannot silently
# become an empty, skipped parametrization after a framework upgrade.
ROUTE_CONTEXTS = (fastapi_routing.iter_route_contexts(app.routes)
                  if hasattr(fastapi_routing, "iter_route_contexts") else app.routes)
SCOPED_ROUTES = [
    route for route in ROUTE_CONTEXTS
    if isinstance(getattr(route, "original_route", route), APIRoute)
    and "shop_id" in inspect.signature(route.endpoint).parameters
]
assert len(SCOPED_ROUTES) >= 40, "shop authorization route matrix must not be empty"
GLOBAL_PATHS = [
    "/base/image/group-list", "/theme/manage/get-addons-theme-list", "/shop/redirect/types",
    "/system/task/list", "/system/task/task-types", "/system/task/task-status", "/addons/list",
]
_MISSING = object()


def _token(scope=_MISSING, *, subject="1", persisted_account=1):
    payload = {"sub": subject, "exp": datetime.now(UTC) + timedelta(minutes=5), "jti": uuid4().hex}
    if scope is not _MISSING:
        payload["shop_ids"] = scope
    token = jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)
    with SessionLocal() as db:
        db.add(AccessToken(account_id=persisted_account, token_hash=_hash_token(token),
                           expires_at=datetime.now(UTC).replace(tzinfo=None) + timedelta(minutes=5)))
        db.commit()
    return {"access-token": token}


@pytest.fixture(scope="module")
def own_headers():
    return _token([1])


@pytest.fixture(scope="module")
def denial_headers():
    return {"no_token": {}, "empty": _token([]), "missing": _token(),
            "malformed": _token([1, True]), "cross_shop": _token([999999])}


def _request(route, headers, shop_id=1):
    method = next(iter(route.methods))
    kwargs = {"params": {"shop_id": shop_id}, "headers": headers}
    if "file" in inspect.signature(route.endpoint).parameters:
        kwargs["files"] = {"file": ("safe.png", b"test", "image/png")}
        kwargs["data"] = {"source_store": "test.myshopify.com", "currency": "USD",
                          "confirmation_digest": "0" * 64}
    elif method == "POST":
        kwargs["json"] = {}
    # Resource paths need concrete IDs; malformed placeholders only exercise validation.
    path = route.path.replace("{media_id}", "99999999")
    return client.request(method, path, **kwargs)


@pytest.mark.parametrize("route", SCOPED_ROUTES, ids=lambda route: next(iter(route.methods)) + route.path)
@pytest.mark.parametrize("mode", ["no_token", "empty", "missing", "malformed", "cross_shop"])
def test_every_scoped_route_denies_before_operations(route, mode, denial_headers):
    response = _request(route, denial_headers[mode])
    assert response.status_code == (401 if mode == "no_token" else 403), response.text


@pytest.mark.parametrize("route", SCOPED_ROUTES, ids=lambda route: next(iter(route.methods)) + route.path)
def test_own_scope_cannot_request_another_shop(route, own_headers, objects):
    response = _request(route, own_headers, shop_id=objects["foreign_shop"])
    assert response.status_code == 403, response.text


@pytest.mark.parametrize("route", [r for r in SCOPED_ROUTES if "GET" in r.methods], ids=lambda route: route.path)
def test_authorized_scoped_reads_remain_available(route, own_headers):
    response = _request(route, own_headers)
    # Missing resource IDs must not masquerade as successful catalog lists.
    expected = 404 if "{media_id}" in route.path else 200
    assert response.status_code == expected, response.text


@pytest.mark.parametrize("path", GLOBAL_PATHS)
def test_labeled_global_catalogs_are_auth_only(path, denial_headers):
    assert client.get(PREFIX + path).status_code == 401
    assert client.get(PREFIX + path, headers=denial_headers["empty"]).status_code == 200


@pytest.mark.parametrize("scope", [None, [], {}, "1", [True], [1.0], ["1"], [0], [-1], [1, False], [1, 0], [1, "2"]])
def test_shared_scope_rejects_malformed_grants(scope):
    with pytest.raises(HTTPException) as exc:
        require_shop_access({"shop_ids": scope, "role": "superadmin"}, 1)
    assert exc.value.status_code == 403


@pytest.mark.parametrize("shop_id", [True, False, 1.0, "1", 0, -1, None])
def test_shared_scope_requires_exact_positive_shop_integer(shop_id):
    with pytest.raises(HTTPException) as exc:
        require_shop_access({"shop_ids": [1]}, shop_id)
    assert exc.value.status_code == 403


def test_shared_scope_accepts_only_explicit_grants():
    require_shop_access({"shop_ids": [1, 2]}, 1)
    with pytest.raises(HTTPException) as exc:
        require_shop_access({"role": "superadmin"}, 1)
    assert exc.value.status_code == 403


@pytest.fixture(scope="module")
def objects():
    """Only isolated fixtures; don't assume a business DB or pre-existing other shop."""
    with SessionLocal() as db:
        foreign = Shop(name="scope foreign", handle="scope-" + uuid4().hex)
        db.add(foreign)
        db.flush()
        rows = {}
        for key, shop_id in [("own", 1), ("foreign", foreign.id)]:
            product = Product(shop_id=shop_id, title=key)
            db.add(product)
            db.flush()
            entries = {
                "collection": Collection(shop_id=shop_id, title=key, handle="scope-" + key),
                "customer": Customer(shop_id=shop_id, email=key + "@scope.invalid"),
                "coupon": Coupon(shop_id=shop_id, title=key, code=uuid4().hex[:12]),
                "page": ShopPage(shop_id=shop_id, title=key, handle="scope-" + key),
                "redirect": ShopRedirect(shop_id=shop_id, redirect_type="301", from_path="/" + key, to_path="/"),
                "theme": ShopTheme(shop_id=shop_id, identity="scope", name=key),
                "menu": ShopMenu(shop_id=shop_id, name=key),
                "image": ImageMedia(shop_id=shop_id, name=key, path="/scope/" + key, group_type="common"),
                "review": ProductReview(shop_id=shop_id, product_id=product.id, stars=5, status=1),
                "product": product,
            }
            db.add_all(list(entries.values()))
            db.flush()
            rows[key] = {name: value.id for name, value in entries.items()}
        # Deliberately inconsistent legacy child: matching menu_id is NOT enough.
        child = ShopMenuItem(shop_id=foreign.id, menu_id=rows["own"]["menu"], name="foreign legacy child")
        db.add(child)
        db.commit()
        rows["foreign_child"] = child.id
        rows["foreign_shop"] = foreign.id
        return rows


OBJECT_WRITES = [
    ("/customer/manage/delete", "customer", "ids"),
    ("/coupon/manage/delete", "coupon", "ids"),
    ("/shop/page/save", "page", "id"), ("/shop/page/delete", "page", "ids"),
    ("/shop/redirect/save", "redirect", "id"), ("/shop/redirect/delete", "redirect", "ids"),
    ("/theme/manage/shop-delete-theme", "theme", "theme_id"), ("/theme/diy/publish", "theme", "theme_id"),
    ("/product/collection/update", "collection", "id"), ("/product/collection/delete", "collection", "ids"),
    ("/product/review/update", "review", "id"), ("/shop/menu/save", "menu", "menu_id"),
]


@pytest.mark.parametrize("path,key,field", OBJECT_WRITES)
def test_foreign_object_cannot_be_targeted_through_own_shop(path, key, field, objects, own_headers):
    value = objects["foreign"][key]
    payload = {field: [value] if field == "ids" else value, "status": 2, "title": "stolen"}
    response = client.post(PREFIX + path, params={"shop_id": 1}, json=payload, headers=own_headers)
    assert response.status_code == 404, response.text


@pytest.mark.parametrize("path,key,field", OBJECT_WRITES)
@pytest.mark.parametrize("bad", [True, "1", 1.0, 0, -1])
def test_object_ids_do_not_coerce(path, key, field, bad, own_headers):
    response = client.post(PREFIX + path, params={"shop_id": 1},
                           json={field: [bad] if field == "ids" else bad}, headers=own_headers)
    assert response.status_code == 422, response.text


@pytest.mark.parametrize("path,key", [(p, k) for p, k, field in OBJECT_WRITES if field == "ids"])
def test_mixed_batch_does_not_partially_delete(path, key, objects, own_headers):
    response = client.post(PREFIX + path, params={"shop_id": 1},
                           json={"ids": [objects["own"][key], objects["foreign"][key]]}, headers=own_headers)
    assert response.status_code == 404, response.text
    model = {"customer": Customer, "coupon": Coupon, "page": ShopPage,
             "redirect": ShopRedirect, "collection": Collection}[key]
    with SessionLocal() as db:
        obj = db.get(model, objects["own"][key])
        assert obj is not None
        if key == "coupon":
            assert obj.deleted == 0


@pytest.mark.parametrize("key,prefix", [("collection", "collections"), ("page", "pages"), ("product", "products")])
def test_menu_cannot_link_other_shop_objects(key, prefix, objects, own_headers):
    response = client.post(PREFIX + "/shop/menu/save", params={"shop_id": 1}, headers=own_headers,
                           json={"menu_id": objects["own"]["menu"], "menu_items": [
                               {"name": "escape", "url_type": 2, "url_value": f"/{prefix}/scope-foreign",
                                "object_id": objects["foreign"][key]}]})
    assert response.status_code == 404, response.text


def test_menu_child_queries_are_shop_constrained(objects, own_headers):
    response = client.get(PREFIX + "/shop/menu/list", params={"shop_id": 1}, headers=own_headers)
    assert response.status_code == 200
    assert not any(item["id"] == objects["foreign_child"] for menu in response.json()["data"] for item in menu["item"])
    response = client.post(PREFIX + "/shop/menu/save", params={"shop_id": 1}, headers=own_headers,
                           json={"menu_id": objects["own"]["menu"], "menu_items": [{"name": "own"}]})
    assert response.status_code == 200, response.text
    with SessionLocal() as db:
        assert db.get(ShopMenuItem, objects["foreign_child"]) is not None


@pytest.mark.parametrize("path,key", [
    ("/customer/manage/list", "customer"), ("/customer/contacts/list", "customer"),
    ("/coupon/manage/list", "coupon"), ("/shop/page/list", "page"),
    ("/shop/redirect/list", "redirect"), ("/theme/manage/get-shop-theme-list", "theme"),
    ("/product/collection/list", "collection"), ("/product/review/get-review-list", "review"),
    ("/base/image/list", "image"), ("/shop/menu/list", "menu"),
])
def test_list_results_do_not_include_foreign_objects(path, key, objects, own_headers):
    response = client.get(PREFIX + path, params={"shop_id": 1, "pageSize": 1000}, headers=own_headers)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    rows = data["list"] if isinstance(data, dict) else data
    ids = {row["id"] for row in rows}
    assert objects["own"][key] in ids
    assert objects["foreign"][key] not in ids


def test_review_cannot_write_a_foreign_product_through_corrupted_child(objects, own_headers):
    with SessionLocal() as db:
        review = ProductReview(shop_id=1, product_id=objects["foreign"]["product"], stars=5, status=1)
        db.add(review)
        db.commit()
        review_id = review.id
    response = client.post(PREFIX + "/product/review/update", params={"shop_id": 1}, headers=own_headers,
                           json={"id": review_id, "status": 2})
    assert response.status_code == 404, response.text
    with SessionLocal() as db:
        assert db.get(ProductReview, review_id).status == 1


def test_menu_validates_all_links_before_deleting_old_items(objects, own_headers):
    with SessionLocal() as db:
        previous = {row.id for row in db.scalars(select(ShopMenuItem).where(
            ShopMenuItem.menu_id == objects["own"]["menu"], ShopMenuItem.shop_id == 1))}
    response = client.post(PREFIX + "/shop/menu/save", params={"shop_id": 1}, headers=own_headers,
                           json={"menu_id": objects["own"]["menu"], "menu_items": [
                               {"name": "valid", "url_value": "/pages/scope-own", "object_id": objects["own"]["page"]},
                               {"name": "invalid", "child": [
                                   {"url_value": "/pages/scope-foreign", "object_id": objects["foreign"]["page"]},
                               ]},
                           ]})
    assert response.status_code == 404, response.text
    with SessionLocal() as db:
        after = {row.id for row in db.scalars(select(ShopMenuItem).where(
            ShopMenuItem.menu_id == objects["own"]["menu"], ShopMenuItem.shop_id == 1))}
    assert previous == after


@pytest.mark.parametrize("value", ["https://foreign.invalid/pages/scope-own", "//foreign.invalid/pages/scope-own",
                                    "pages/scope-own", "/pages/%2e%2e", "/pages/scope-own#fragment",
                                    "/pages/scope-own?shop=2", "/unknown/scope-own", "/pages/wrong-handle"])
def test_menu_object_links_fail_closed_on_ambiguous_routes(value, objects, own_headers):
    response = client.post(PREFIX + "/shop/menu/save", params={"shop_id": 1}, headers=own_headers,
                           json={"menu_id": objects["own"]["menu"], "menu_items": [
                               {"name": "link", "url_value": value, "object_id": objects["own"]["page"]}]})
    assert response.status_code == 422, response.text


def test_malformed_scope_never_reaches_duplicate_misc_redirect_route():
    with pytest.raises(HTTPException) as exc:
        misc.redirect_list(shop_id=1, db=None, account={"shop_ids": []})
    assert exc.value.status_code == 403


@pytest.mark.parametrize("scope", [None, [True], [1.0], ["1"], [1, -2], {}])
def test_signed_bad_scopes_rejected_without_role_expansion(scope):
    response = client.get(PREFIX + "/system/basic/get", params={"shop_id": 1}, headers=_token(scope))
    assert response.status_code == 403, response.text


@pytest.mark.parametrize("subject", ["0", "-1", "1.0", "bad", "", None, True, 1])
def test_signed_malformed_subjects_are_unauthorized(subject):
    response = client.get(PREFIX + "/system/basic/get", params={"shop_id": 1}, headers=_token([1], subject=subject))
    assert response.status_code == 401, response.text


def test_token_owner_mismatch_is_unauthorized():
    response = client.get(PREFIX + "/system/basic/get", params={"shop_id": 1},
                          headers=_token([1], persisted_account=999999))
    assert response.status_code == 401


@pytest.mark.parametrize("state", ["disabled", "removed"])
def test_live_account_status_is_checked(state):
    with SessionLocal() as db:
        account = ManagerAccount(username="scope-" + uuid4().hex, password_hash="unused", status=1)
        db.add(account)
        db.commit()
        account_id = account.id
    headers = _token([1], subject=str(account_id), persisted_account=account_id)
    assert client.get(PREFIX + "/system/basic/get", params={"shop_id": 1}, headers=headers).status_code == 200
    with SessionLocal() as db:
        account = db.get(ManagerAccount, account_id)
        if state == "removed":
            db.delete(account)
        else:
            account.status = 2
        db.commit()
    assert client.get(PREFIX + "/system/basic/get", params={"shop_id": 1}, headers=headers).status_code == 401


@pytest.mark.parametrize("group", [
    "../escape", "..\\escape", "/absolute", "C:\\escape", "common/../../other", "unknown",
])
def test_upload_group_traversal_rejected(group, tmp_path, monkeypatch, own_headers):
    root = tmp_path / "uploads"
    monkeypatch.setattr(settings, "upload_dir", str(root))
    response = client.post(PREFIX + "/base/image/upload-image", params={"shop_id": 1, "group_type": group},
                           files={"file": ("evil.php", b"bytes", "image/png")}, headers=own_headers)
    assert response.status_code == 422, response.text
    assert not root.exists()


def test_upload_uses_mime_extension_not_untrusted_filename(tmp_path, monkeypatch, own_headers):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    response = client.post(PREFIX + "/base/image/upload-image", params={"shop_id": 1},
                           files={"file": ("../../evil.php", b"image", "image/png")}, headers=own_headers)
    assert response.status_code == 200, response.text
    files = [p for p in tmp_path.rglob("*") if p.is_file()]
    assert len(files) == 1 and files[0].suffix == ".png"
    assert files[0].is_relative_to(tmp_path / "1")


@pytest.mark.parametrize("content_type", ["text/html", "image/svg+xml", "application/octet-stream"])
def test_upload_rejects_nonallowlisted_type_before_write(content_type, tmp_path, monkeypatch, own_headers):
    root = tmp_path / "uploads"
    monkeypatch.setattr(settings, "upload_dir", str(root))
    response = client.post(PREFIX + "/base/image/upload-image", params={"shop_id": 1}, headers=own_headers,
                           files={"file": ("looks-like-image.png", b"content", content_type)})
    assert response.status_code == 415, response.text
    assert not root.exists()


def test_upload_is_read_bounded_and_oversize_writes_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "uploads"))
    monkeypatch.setattr(settings, "upload_max_size_bytes", 3)
    class RecordingUpload:
        content_type = "image/png"
        filename = "x.png"
        async def read(self, size=-1):
            assert size == 4
            return b"1234"
    with pytest.raises(HTTPException) as exc:
        asyncio.run(image.upload_image(1, RecordingUpload(), "", db=None, account={"shop_ids": [1]}))
    assert exc.value.status_code == 413
    assert not (tmp_path / "uploads").exists()


def test_upload_database_failure_cleans_new_file_only(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    unrelated = tmp_path / "keep.txt"
    unrelated.write_bytes(b"keep")
    class FailingDB:
        def add(self, row):
            pass
        def commit(self):
            raise RuntimeError("injected commit failure")
        def rollback(self):
            self.rolled_back = True
    db = FailingDB()
    upload = UploadFile(BytesIO(b"image"), filename="x.png", headers=Headers({"content-type": "image/png"}))
    with pytest.raises(RuntimeError, match="injected"):
        asyncio.run(image.upload_image(1, upload, "", db=db, account={"shop_ids": [1]}))
    assert db.rolled_back
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == [unrelated]


def test_upload_collision_does_not_remove_preexisting_file(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    fixed_id = uuid4()
    monkeypatch.setattr(image.uuid, "uuid4", lambda: fixed_id)
    target = tmp_path / "1" / "common" / datetime.now().strftime("%Y/%m/%d") / (fixed_id.hex + ".png")
    target.parent.mkdir(parents=True)
    target.write_bytes(b"original")
    class DummyDB:
        def rollback(self):
            pass
    upload = UploadFile(BytesIO(b"replacement"), filename="x.png", headers=Headers({"content-type": "image/png"}))
    with pytest.raises(FileExistsError):
        asyncio.run(image.upload_image(1, upload, "", db=DummyDB(), account={"shop_ids": [1]}))
    assert target.read_bytes() == b"original"
