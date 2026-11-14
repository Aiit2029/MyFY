"""鉴权：access-token 签发、落库、校验（对齐 Fecify 的 access-token 头机制）。

- Fecify 后台用自定义头 `access-token`（非标准 Bearer）。
- 令牌用 JWT 签发（load 里带 account_id 与可访问 shop 列表）。
- 签发时把令牌的 sha256 写入 `access_token` 表，校验时比对哈希与过期，
  从而支持撤销（登出删除 / 显式吊销）。
"""
import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Depends, Header, HTTPException, status
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db


def _hash_token(token: str) -> str:
    """令牌 sha256（库内不存明文令牌）。"""
    return hashlib.sha256(token.encode()).hexdigest()


def create_access_token(account_id: int, shop_ids: list[int] | None = None) -> str:
    expire = datetime.now(UTC) + timedelta(minutes=settings.access_token_expire_minutes)
    payload = {
        "sub": str(account_id),
        "shop_ids": shop_ids or [],
        "exp": expire,
        "jti": secrets.token_hex(16),  # 每次签发唯一，避免同秒同 payload 产生相同 token
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def persist_access_token(db: Session, account_id: int, token: str) -> None:
    """把令牌哈希 + 过期时间落库，便于撤销与审计。"""
    from app.models import AccessToken

    payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    expire = datetime.fromtimestamp(payload["exp"], tz=UTC).replace(tzinfo=None)
    db.add(AccessToken(
        account_id=account_id,
        token_hash=_hash_token(token),
        client_type=10,
        expires_at=expire,
    ))
    db.commit()


def revoke_access_token(db: Session, token: str) -> bool:
    """删除令牌记录（登出/吊销）。返回是否确实删除了一条。"""
    from app.models import AccessToken

    row = db.scalar(select(AccessToken).where(AccessToken.token_hash == _hash_token(token)))
    if row is None:
        return False
    db.delete(row)
    db.commit()
    return True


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
    """从 access-token 头（或 Authorization: Bearer）解析并校验当前账号。

    返回 {account_id, shop_ids, token}。校验分两层：
    1. JWT 签名 + 过期。
    2. access_token 表是否存在（未被撤销）且未过期。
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

    # 落库校验：存在且未过期
    from app.models import AccessToken

    row = db.scalar(select(AccessToken).where(AccessToken.token_hash == _hash_token(token)))
    if row is None or row.expires_at < datetime.now():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="access-token revoked or expired",
        )

    return {"account_id": int(payload["sub"]), "shop_ids": payload.get("shop_ids", []), "token": token}
