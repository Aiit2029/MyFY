"""统一响应信封与分页结构（对齐 HAR 里 {"code":200,"data":...,"message":"success"}）。"""
from typing import Any

from pydantic import BaseModel, Field


class ApiResponse[T](BaseModel):
    code: int = 200
    data: T | None = None
    message: str = "success"


class PageData[T](BaseModel):
    items: list[T] = Field(default_factory=list)
    total: int = 0
    page_size: int = 10
    total_page: int = 0


def ok(data: Any = None, message: str = "success", code: int = 200) -> dict[str, Any]:
    return {"code": code, "data": data, "message": message}


def paginated[T](items: list[T], total: int, page_size: int) -> dict[str, Any]:
    total_page = (total + page_size - 1) // page_size if page_size else 0
    return {
        "list": items,
        "total": total,
        "page_size": page_size,
        "total_page": total_page,
    }
