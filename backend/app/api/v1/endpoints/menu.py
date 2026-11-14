"""导航菜单接口（对齐 shop/menu/list + save）。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import get_current_account
from app.db.session import get_db
from app.models import ShopMenu, ShopMenuItem
from app.schemas.common import ok

router = APIRouter()


@router.get("/shop/menu/list")
def menu_list(
    shop_id: int,
    db: Session = Depends(get_db),
    account: dict = Depends(get_current_account),
):
    menus = db.scalars(select(ShopMenu).where(ShopMenu.shop_id == shop_id)).all()
    result = []
    for m in menus:
        items = db.scalars(select(ShopMenuItem).where(ShopMenuItem.menu_id == m.id)).all()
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
    menu_id = payload.get("menu_id")
    menu_name = payload.get("menu_name")

    if menu_id:
        menu = db.scalar(select(ShopMenu).where(ShopMenu.id == menu_id, ShopMenu.shop_id == shop_id))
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
        old = db.scalars(select(ShopMenuItem).where(ShopMenuItem.menu_id == menu.id)).all()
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
