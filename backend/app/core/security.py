"""鉴权：access-token 签发与校验（对齐 Fecify 的 access-token 头机制）。

说明：Fecify 后台用自定义头 `access-token` + `client-type`，而非标准 Bearer。
这里用 JWT 实现 access-token（load 里带 account_id 与可访问的 shop 列表），
生产上 token 会落 access_token 表存 sha256，便于撤销；此处先给最小可用实现。
"""
from datetime import UTC, datetime, timedelta

from fastapi import Depends, Header, HTTPException, status
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db


def create_access_token(account_id: int, shop_ids: list[int] | None = None) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {
        "sub": str(account_id),
        "shop_ids": shop_ids or [],
        "exp": expire,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError as err:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="invalid or expired access-token",
        ) from err


def get_current_account(
    access_token: str | None = Header(default=None, alias="access-token"),
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict:
    """从 access-token 头（或 Authorization: Bearer）解析当前账号。

    返回 {account_id, shop_ids}。生产上应配合 access_token 表校验撤销状态。
    """
    token: str | None = None
    if access_token:
        # Fecify 原生方式：access-token 头给原始 token
        token = access_token
    elif authorization:
        scheme, _, param = authorization.partition(" ")
        if scheme.lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="invalid authorization scheme",
            )
        token = param
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="missing access-token",
        )
    payload = decode_access_token(token)
    return {"account_id": int(payload["sub"]), "shop_ids": payload.get("shop_ids", [])}
