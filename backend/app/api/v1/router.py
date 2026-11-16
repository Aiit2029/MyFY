"""路由聚合。"""
from fastapi import APIRouter

from app.api.v1.endpoints import (
    auth,
    content,
    coupon,
    customer,
    image,
    image_migration,
    menu,
    misc,
    order,
    product,
    product_import,
    publication,
    settings,
    system,
    theme,
)

api_router = APIRouter()
api_router.include_router(auth.router, tags=["auth"])
api_router.include_router(settings.router, tags=["settings"])
api_router.include_router(image.router, tags=["image"])
api_router.include_router(image_migration.router, tags=["image-migration"])
api_router.include_router(product.router, tags=["product"])
api_router.include_router(product_import.router, tags=["product-import"])
api_router.include_router(publication.router, tags=["publication"])
api_router.include_router(customer.router, tags=["customer"])
api_router.include_router(coupon.router, tags=["coupon"])
api_router.include_router(order.router, tags=["order"])
api_router.include_router(menu.router, tags=["menu"])
api_router.include_router(theme.router, tags=["theme"])
api_router.include_router(content.router, tags=["content"])
api_router.include_router(system.router, tags=["system"])
api_router.include_router(misc.router, tags=["misc"])
