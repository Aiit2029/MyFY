"""导航菜单接口（对齐 shop/menu/list + save）。"""
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account, require_shop_access, require_shop_object
from app.db.session import get_db
from app.models import Collection, Product, ShopMenu, ShopMenuItem, ShopPage
from app.schemas.common import ok

router = APIRouter()


def _validate_links(db: Session, shop_id: int, nodes) -> None:
    """Validate the whole tree before replacing existing items.

    Referenced objects must use a supported local route; unknown object types
    fail closed instead of guessing an enum and associating another shop's row.
    """
    pending = [(nodes, 1)]
    count = 0
    while pending:
        siblings, depth = pending.pop()
        if type(siblings) is not list or depth > 20:
            raise HTTPException(status_code=422, detail="invalid menu tree")
        for node in siblings:
            count += 1
            if type(node) is not dict or count > 1000:
                raise HTTPException(status_code=422, detail="invalid menu tree")
            object_id = node.get("object_id", 0)
            if type(object_id) is not int or object_id < 0:
                raise HTTPException(status_code=422, detail="invalid menu object id")
            if object_id:
                value = node.get("url_value")
                if not isinstance(value, str):
                    raise HTTPException(status_code=422, detail="local object link required")
                try:
                    url = urlsplit(value)
                except ValueError as err:
                    raise HTTPException(status_code=422, detail="invalid menu object link") from err
                parts = url.path.split("/")
                model = {"collections": Collection, "products": Product, "pages": ShopPage}.get(
                    parts[1] if len(parts) == 3 else None
                )
                if (url.scheme or url.netloc or url.query or url.fragment or model is None
                        or not value.startswith("/") or not parts[2] or "\\" in value or "%" in value):
                    raise HTTPException(status_code=422, detail="unsupported menu object link")
                obj = require_shop_object(db, model, shop_id, object_id)
                if model in (Collection, ShopPage) and obj.handle != parts[2]:
                    raise HTTPException(status_code=422, detail="menu object link does not match handle")
                if model is Product and obj.deleted:
                    raise HTTPException(status_code=404, detail="shop object not found")
            pending.append((node.get("child", []), depth + 1))


@router.get("/shop/menu/list")
def menu_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    require_shop_access(account, shop_id)
    menus = db.scalars(select(ShopMenu).where(ShopMenu.shop_id == shop_id)).all()
    result = []
    for m in menus:
        items = db.scalars(select(ShopMenuItem).where(
            ShopMenuItem.menu_id == m.id, ShopMenuItem.shop_id == shop_id,
        )).all()
        result.append({
            "id": m.id,
            "name": m.name,
            "item": [
                {
                    "id": i.id,
                    "name": i.name,
                    "parent_id": i.parent_id,
                    "url_type": i.url_type,
                    "url_value": i.url_value,
                    "object_id": i.object_id,
                    "object_title": i.object_title,
                    "level": i.level,
                    "position": i.position,
                }
                for i in items
            ],
        })
    return ok(result)


@router.post("/shop/menu/save")
def menu_save(
    shop_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    """整树保存：payload = {menu_id?, menu_name, menu_items: [...]}。

    简化策略：删除该菜单旧 items 后全量重建（整包风格）。
    """
    require_shop_access(account, shop_id)
    menu_id = payload.get("menu_id")
    menu_name = payload.get("menu_name")

    _validate_links(db, shop_id, payload.get("menu_items", []))
    if menu_id is not None:
        menu = require_shop_object(db, ShopMenu, shop_id, menu_id)
    else:
        menu = None
    if menu is None:
        menu = ShopMenu(shop_id=shop_id, name=menu_name or "导航菜单")
        db.add(menu)
        db.flush()
    else:
        if menu_name:
            menu.name = menu_name
        # 清空旧 items 重建
        old = db.scalars(select(ShopMenuItem).where(
            ShopMenuItem.menu_id == menu.id, ShopMenuItem.shop_id == shop_id,
        )).all()
        for i in old:
            db.delete(i)

    def _walk(node, parent_id: int, level: int):
        item = ShopMenuItem(
            shop_id=shop_id,
            menu_id=menu.id,
            name=node.get("name", ""),
            parent_id=parent_id,
            url_type=node.get("url_type", 0),
            url_value=node.get("url_value"),
            object_id=node.get("object_id", 0),
            object_title=node.get("object_title"),
            open_new=node.get("open_new", 2),
            is_hidden=node.get("is_hidden", 2),
            level=level,
            position=node.get("position", 0),
        )
        db.add(item)
        db.flush()
        for child in node.get("child", []):
            _walk(child, item.id, level + 1)

    for node in payload.get("menu_items", []):
        _walk(node, 0, 1)

    db.commit()
    return ok({"id": menu.id, "name": menu.name})
