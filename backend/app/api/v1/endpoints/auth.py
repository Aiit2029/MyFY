"""认证接口：登录派发 access-token、登出撤销（对齐 Fecify 的 access-token 机制）。"""
import bcrypt
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import create_access_token, persist_access_token, revoke_access_token
from app.db.session import get_db
from app.models import ManagerAccount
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
    token = create_access_token(acct.id)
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
