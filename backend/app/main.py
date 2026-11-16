"""FastAPI 应用入口。"""
from fastapi import FastAPI

from app.admin_ui import router as admin_router
from app.api.v1.router import api_router
from app.core.config import settings

app = FastAPI(title=settings.app_name, debug=settings.debug)

app.include_router(api_router, prefix=settings.api_v1_prefix)
app.include_router(admin_router)


@app.get("/health")
def health():
    return {"status": "ok"}
