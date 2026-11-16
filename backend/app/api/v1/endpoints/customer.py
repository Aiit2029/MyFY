"""客户接口（对齐 customer/manage/create + list + delete + contacts/list）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_objects
from app.db.session import get_db
from app.models import Customer
from app.schemas.common import ok, paginated

router = APIRouter()


@router.get("/customer/manage/list")
def customer_list(
    shop_id: int,
    pageNum: int = 1,
    pageSize: int = 10,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    q = select(Customer).where(Customer.shop_id == shop_id)
    total = len(db.scalars(q).all())
    items = db.scalars(q.order_by(Customer.id.desc()).offset((pageNum - 1) * pageSize).limit(pageSize)).all()
    data = [
        {
            "id": c.id,
            "first_name": c.first_name,
            "last_name": c.last_name,
            "email": c.email,
            "phone": c.phone,
            "accepts_marketing": c.accepts_marketing,
        }
        for c in items
    ]
    return ok(paginated(data, total, pageSize))


@router.post("/customer/manage/create")
def customer_create(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    c = Customer(
        shop_id=shop_id,
        first_name=payload.get("first_name"),
        last_name=payload.get("last_name"),
        email=payload.get("email"),
        phone=payload.get("phone"),
        number_code=payload.get("numberCode") or payload.get("number_code"),
        accepts_marketing=payload.get("accepts_marketing", 2),
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    return ok({"id": c.id, "email": c.email})


@router.post("/customer/manage/delete")
def customer_delete(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    ids = payload.get("ids", [])
    for c in require_shop_objects(db, Customer, shop_id, ids):
        db.delete(c)
    db.commit()
    return ok({"deleted": len(ids)})


@router.get("/customer/contacts/list")
def customer_contacts(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    items = db.scalars(select(Customer).where(Customer.shop_id == shop_id)).all()
    return ok([
        {"id": c.id, "name": f"{c.first_name or ''} {c.last_name or ''}".strip(), "email": c.email}
        for c in items
    ])
