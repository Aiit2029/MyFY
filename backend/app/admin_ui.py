"""Dependency-free import workbench; API authorization remains on every API route."""

import json
import re
from html import escape
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse, Response

from app.core.config import settings

router = APIRouter(include_in_schema=False)
_STATIC = Path(__file__).parent / "static" / "import-admin"
_CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
    "base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"
)
_HEADERS = {
    "Content-Security-Policy": _CSP,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}
_ASSETS = {"admin.js": "text/javascript", "admin.css": "text/css"}


def _config() -> str:
    # A path-only prefix cannot redirect credentials to another origin. Fail closed
    # rather than normalizing a configured URL, query, escape or traversal segment.
    prefix = settings.api_v1_prefix
    if not re.fullmatch(r"(?:/[A-Za-z0-9_-]+)+/?|", prefix):
        raise HTTPException(503, "导入管理页 API 路径配置无效", headers=_HEADERS)
    return escape(json.dumps({"apiPrefix": prefix.rstrip("/")}, ensure_ascii=True), quote=True)


@router.get("/admin/import", response_class=HTMLResponse)
@router.get("/admin/import/", response_class=HTMLResponse)
def import_admin():
    page = (_STATIC / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(page.replace("__IMPORT_ADMIN_CONFIG__", _config()), headers=_HEADERS)


@router.get("/admin/import/assets/{asset_path:path}")
def import_admin_asset(asset_path: str):
    # Never join arbitrary request paths. Only these two literal files are public.
    media_type = _ASSETS.get(asset_path)
    if media_type is None:
        return Response(status_code=404, headers=_HEADERS)
    return Response((_STATIC / asset_path).read_bytes(), media_type=media_type, headers=_HEADERS)
