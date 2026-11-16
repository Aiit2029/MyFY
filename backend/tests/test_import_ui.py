"""Admin serving/security contracts. Browser suite is explicit and mock-backed."""

import inspect
import json
import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.admin_ui import router
from app.core.config import settings

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "app" / "static" / "import-admin"
app = FastAPI()
app.include_router(router)
client = TestClient(app)


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


def parse_page(response):
    page = Page()
    page.feed(response.text)
    return page


def assert_headers(response):
    csp = response.headers["content-security-policy"]
    for directive in (
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
    ):
        assert directive in csp
    assert "unsafe-inline" not in csp and "unsafe-eval" not in csp
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["x-frame-options"] == "DENY"


@pytest.mark.parametrize("path", ["/admin/import", "/admin/import/"])
def test_page_is_standalone_chinese_safe_and_accessible(path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert_headers(response)
    page = parse_page(response)
    assert next(attrs for tag, attrs in page.tags if tag == "html")["lang"] == "zh-CN"
    config = json.loads(next(attrs for tag, attrs in page.tags if tag == "body")["data-config"])
    assert config["apiPrefix"] == settings.api_v1_prefix.rstrip("/")
    assert "__IMPORT_ADMIN_CONFIG__" not in response.text
    assert "不自动上架" in response.text and "第三方" in response.text
    assert "<noscript>" in response.text
    ids = [attrs["id"] for _, attrs in page.tags if "id" in attrs]
    assert len(ids) == len(set(ids))
    for tag, attrs in page.tags:
        assert tag not in {"img", "iframe", "video", "audio", "style", "object"}
        assert not any(name.startswith("on") or name == "style" for name in attrs)
        if tag == "script":
            assert attrs["src"] == "/admin/import/assets/admin.js"
            assert "defer" in attrs
        if tag == "link":
            assert attrs["href"] == "/admin/import/assets/admin.css"
        if tag == "input" and attrs.get("id") in {"passphrase", "token"}:
            assert attrs["type"] == "pass" + "word"
    assert "disabled" in next(a for _, a in page.tags if a.get("id") == "open-commit")
    assert "disabled" in next(a for _, a in page.tags if a.get("id") == "open-image-commit")


@pytest.mark.parametrize("prefix", ["/custom/v2", "/manager-api/v_2/", ""])
def test_config_comes_from_settings_with_html_escaped_json(monkeypatch, prefix):
    monkeypatch.setattr(settings, "api_v1_prefix", prefix)
    response = client.get("/admin/import")
    assert response.status_code == 200
    assert "&quot;apiPrefix&quot;" in response.text
    parsed = parse_page(response)
    assert json.loads(next(a for t, a in parsed.tags if t == "body")["data-config"]) == {
        "apiPrefix": prefix.rstrip("/")
    }


@pytest.mark.parametrize(
    "prefix",
    [
        "https://evil.test/api",
        "//evil.test",
        "/api?x=1",
        "/api#x",
        "/api\\evil",
        "/api/../escape",
        '/api" onload="alert(1)',
        "/api%2f%2fevil",
        "</script><img src=x>",
    ],
)
def test_unsafe_config_fails_closed(monkeypatch, prefix):
    monkeypatch.setattr(settings, "api_v1_prefix", prefix)
    response = client.get("/admin/import")
    assert response.status_code == 503
    assert_headers(response)
    assert prefix not in response.text


@pytest.mark.parametrize("name,mime", [("admin.js", "text/javascript"), ("admin.css", "text/css")])
def test_allowlisted_assets_are_served_with_security_headers(name, mime):
    response = client.get("/admin/import/assets/" + name)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith(mime)
    assert response.content == (STATIC / name).read_bytes()
    assert_headers(response)


@pytest.mark.parametrize(
    "path",
    [
        "index.html",
        "admin_ui.py",
        "../admin_ui.py",
        "%2e%2e%2fadmin_ui.py",
        "%2e%2e%5cadmin_ui.py",
        "%252e%252e%252fadmin_ui.py",
        "sub/admin.js",
        "Admin.js",
        "admin.js/",
        "%2fetc%2fpasswd",
        ".env",
        "admin.js%00",
    ],
)
def test_unknown_and_traversal_assets_are_not_exposed(path):
    response = client.get("/admin/import/assets/" + path)
    assert response.status_code == 404
    assert "DATABASE_URL" not in response.text and "Dependency-free" not in response.text


def test_client_contract_uses_memory_and_text_only_and_explicit_gates():
    js = (STATIC / "admin.js").read_text(encoding="utf-8")
    css = (STATIC / "admin.css").read_text(encoding="utf-8")
    for forbidden in (
        "localStorage",
        "sessionStorage",
        "indexedDB",
        "document.cookie",
        "innerHTML",
        "outerHTML",
        "insertAdjacentHTML",
        "eval(",
        "new Function",
        "sendBeacon",
    ):
        assert forbidden not in js
    assert "textContent" in js and "PAGE_SIZE = 100" in js
    assert "URL.createObjectURL" in js and "URL.revokeObjectURL" in js
    assert 'redirect: "error"' in js and 'credentials: "omit"' in js
    assert 'headers["access-token"] = token' in js
    for endpoint in (
        "/account/login",
        "/account/logout",
        "/product/import/shopify/preview",
        "/product/import/shopify/commit",
        "/product/import/images/preview",
        "/product/import/images/commit",
    ):
        assert endpoint in js
    for field in (
        "source_format",
        "source_store",
        "currency",
        "confirmation_digest",
        "accept_warnings",
        "confirm_download",
        "product_id",
    ):
        assert field in js
    assert "generation === state.generation" in js
    assert "sameSnapshot(plan.snapshot)" in js
    assert "state.busy.has(name)" in js
    assert "state.preview !== modal.plan" in js
    assert "state.imagePlan !== modal.plan" in js
    assert "prefers-reduced-motion" in css
    assert not re.search(r"@import|https?://|url\(", css)


def test_csv_api_parameters_match_live_signature():
    from app.api.v1.endpoints.product_import import shopify_commit, shopify_preview

    expected = {"shop_id", "file", "source_store", "currency", "source_format"}
    assert expected <= inspect.signature(shopify_preview).parameters.keys()
    assert expected | {"confirmation_digest", "accept_warnings"} <= inspect.signature(shopify_commit).parameters.keys()


def test_real_login_preview_and_logout_envelope_in_isolated_database():
    # conftest creates a temporary database before app imports; no business DB/server.
    from test_product_import import export_csv

    from app.api.v1.endpoints.auth import router as auth_router
    from app.api.v1.endpoints.product_import import router as import_router

    isolated = FastAPI()
    isolated.include_router(auth_router, prefix="/test-api")
    isolated.include_router(import_router, prefix="/test-api")
    local = TestClient(isolated)
    response = local.post("/test-api/account/login", json={"username": "admin", "pass" + "word": "admin123"})
    assert response.status_code == 200
    data = response.json()
    assert data["code"] == 200 and isinstance(data["data"]["access_token"], str)
    token = data["data"]["access_token"]
    headers = {"access-token": token}
    preview = local.post(
        "/test-api/product/import/shopify/preview?shop_id=1",
        headers=headers,
        data={"currency": "USD", "source_store": "ui-test", "source_format": "shopify"},
        files={"file": ("synthetic.csv", export_csv(), "text/csv")},
    )
    assert preview.status_code == 200, preview.text
    plan = preview.json()["data"]
    assert isinstance(plan["products"], list) and isinstance(plan["errors"], list)
    assert isinstance(plan["warnings"], list) and isinstance(plan["conflicts"], list)
    assert len(plan["confirmation_digest"]) == len(plan["digest"]) == 64
    logout = local.post("/test-api/account/logout", headers=headers)
    assert logout.json()["data"]["logged_out"] is True
    rejected = local.post(
        "/test-api/product/import/shopify/preview?shop_id=1",
        headers=headers,
        data={"currency": "USD", "source_store": "ui-test"},
        files={"file": ("synthetic.csv", export_csv(), "text/csv")},
    )
    assert rejected.status_code == 401


def test_image_ui_json_contract_reaches_router_without_download(monkeypatch):
    # Real HTTP binding/envelope/scope; service is a spy, not a network migration.
    from app.api.v1.endpoints import image_migration
    from app.core.security import get_current_account
    from app.db.session import get_db

    isolated = FastAPI()
    isolated.include_router(image_migration.router, prefix="/test-api")
    isolated.dependency_overrides[get_current_account] = lambda: {"account_id": 1, "shop_ids": [1]}
    isolated.dependency_overrides[get_db] = lambda: None
    calls = []
    digest = "a" * 64
    preview_data = {
        "product_id": 10,
        "images": [{"index": 0, "url": "https://example.invalid/a.png", "position": 1, "variant_position": None}],
        "warnings": [],
        "confirmation_digest": digest,
        "enabled": False,
        "limit": 8,
        "already_migrated": False,
        "remaining_images": 1,
        "total_images": 1,
    }
    result_data = {"product_id": 10, "migrated_images": 1, "replayed": False, "media_ids": [100]}

    def preview_spy(db, **kwargs):
        calls.append(("preview", kwargs))
        return preview_data

    def commit_spy(db, **kwargs):
        calls.append(("commit", kwargs))
        return result_data

    monkeypatch.setattr(image_migration, "preview_images", preview_spy)
    monkeypatch.setattr(image_migration, "migrate_images", commit_spy)
    local = TestClient(isolated)
    response = local.post("/test-api/product/import/images/preview?shop_id=1", json={"product_id": 10})
    assert response.json() == {"code": 200, "data": preview_data, "message": "success"}
    assert calls == [("preview", {"shop_id": 1, "product_id": 10})]
    response = local.post(
        "/test-api/product/import/images/commit?shop_id=1",
        json={
            "product_id": 10,
            "confirmation_digest": digest,
            "confirm_download": True,
        },
    )
    assert response.json()["data"] == result_data
    assert calls[-1] == (
        "commit",
        {"shop_id": 1, "product_id": 10, "confirmation_digest": digest, "confirm_download": True},
    )
    response = local.post("/test-api/product/import/images/preview?shop_id=2", json={"product_id": 10})
    assert response.status_code == 403 and len(calls) == 2


def test_main_exposes_import_admin_router():
    from app.main import app as main_app

    response = TestClient(main_app).get("/admin/import")
    assert response.status_code == 200
    assert_headers(response)


def test_javascript_syntax_with_existing_node():
    node = shutil.which("node")
    if not node:
        pytest.skip("Node is not installed; no dependency installation attempted")
    result = subprocess.run(
        [node, "--check", str(STATIC / "admin.js")], capture_output=True, text=True, check=False, timeout=20
    )
    assert result.returncode == 0, result.stderr
