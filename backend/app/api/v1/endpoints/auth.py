"""认证接口：登录派发 access-token、登出撤销（对齐 Fecify 的 access-token 机制）。"""
import json

import bcrypt
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import create_access_token, persist_access_token, revoke_access_token
from app.db.session import get_db
from app.models import ManagerAccount, ManagerRole, Shop
from app.schemas.common import ok

router = APIRouter()


@router.post("/account/login")
def login(payload: dict, db: Session = Depends(get_db)):
    username = payload.get("username", "")
    password = payload.get("password", "")
    acct = db.scalar(select(ManagerAccount).where(ManagerAccount.username == username))
    if acct is None:
        raise HTTPException(status_code=401, detail="账号或密码错误")
    # password_hash 存 bcrypt；首次用户尚未有账号时需先 seed
    if not bcrypt.checkpw(password.encode(), acct.password_hash.encode()):
        raise HTTPException(status_code=401, detail="账号或密码错误")
    if acct.status != 1:
        raise HTTPException(status_code=401, detail="账号已停用")
    role = db.get(ManagerRole, acct.role_id) if acct.role_id else None
    try:
        permissions = json.loads(role.permissions) if role and role.permissions else {}
        shop_ids = permissions.get("shop_ids", []) if isinstance(permissions, dict) else []
        if not isinstance(shop_ids, list) or any(type(i) is not int or i <= 0 for i in shop_ids):
            shop_ids = []
    except (ValueError, TypeError):
        shop_ids = []
    allowed = list(db.scalars(select(Shop.id).where(Shop.id.in_(shop_ids))).all())
    token = create_access_token(acct.id, allowed)
    persist_access_token(db, acct.id, token)
    return ok({"access_token": token, "account_id": acct.id, "username": acct.username})


@router.post("/account/logout")
def logout(
    access_token: str | None = Header(default=None, alias="access-token"),
    db: Session = Depends(get_db),
):
    if access_token:
        revoke_access_token(db, access_token)
    return ok({"logged_out": True})
