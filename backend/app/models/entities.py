"""SQLAlchemy 模型（对齐 ddl.sql 的 22 张表）。

已落地：manager_role / manager_account / access_token /
shop / shop_setting / theme_template / shop_theme /
shop_menu / shop_menu_item / shop_page / shop_redirect /
product / product_variant / product_image / image_media /
collection / customer / coupon / `order` / product_review /
addon / shop_addon —— 共 22 张。

字段类型约定：
- 短字符串用 String(n)（能建索引/唯一键）
- 长文本/富文本/JSON 序列化用 Text
- 金额用 Numeric（避免浮点误差）
"""
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now(), nullable=False
    )


# ---- 平台层 ----

class ManagerRole(TimestampMixin, Base):
    __tablename__ = "manager_role"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    permissions: Mapped[str | None] = mapped_column(Text)  # JSON


class ManagerAccount(TimestampMixin, Base):
    __tablename__ = "manager_account"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    nickname: Mapped[str | None] = mapped_column(String(64))
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[int] = mapped_column(Integer, default=1)
    type: Mapped[int] = mapped_column(Integer, default=3)
    role_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("manager_role.id"))
    permission_type: Mapped[int] = mapped_column(Integer, default=2)


class AccessToken(TimestampMixin, Base):
    __tablename__ = "access_token"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    account_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    client_type: Mapped[int] = mapped_column(Integer, default=10)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)


# ---- 店铺层 ----

class Shop(TimestampMixin, Base):
    __tablename__ = "shop"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_type: Mapped[int] = mapped_column(Integer, default=10)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    handle: Mapped[str | None] = mapped_column(String(128), unique=True)
    domain: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[int] = mapped_column(Integer, default=1)


class ShopSetting(TimestampMixin, Base):
    __tablename__ = "shop_setting"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), unique=True)
    site_name: Mapped[str] = mapped_column(String(128), nullable=False)
    site_logo: Mapped[str | None] = mapped_column(String(255))
    site_ico: Mapped[str | None] = mapped_column(String(255))
    site_email: Mapped[str | None] = mapped_column(String(128))
    language: Mapped[str] = mapped_column(String(16), default="en")
    currency: Mapped[str] = mapped_column(String(16), default="USD")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    order_number_prefix: Mapped[str | None] = mapped_column(String(32))
    order_number_suffix: Mapped[str | None] = mapped_column(String(32))
    handle_type: Mapped[int] = mapped_column(Integer, default=2)
    order_guest_query: Mapped[int] = mapped_column(Integer, default=1)
    product_search_like_type: Mapped[str | None] = mapped_column(String(16))
    product_search_type: Mapped[str | None] = mapped_column(String(16))
    # 系统配置扩展位（支付/配送/税/搜索/任务等无独立表的配置，JSON 存储）
    system_config: Mapped[str | None] = mapped_column(Text)


# ---- 主题两级 ----

class ThemeTemplate(TimestampMixin, Base):
    __tablename__ = "theme_template"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    identity: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    img: Mapped[str | None] = mapped_column(String(255))
    sections: Mapped[str | None] = mapped_column(Text)  # JSON


class ShopTheme(TimestampMixin, Base):
    __tablename__ = "shop_theme"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    identity: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str | None] = mapped_column(String(128))
    is_default: Mapped[int] = mapped_column(Integer, default=2)
    type: Mapped[int] = mapped_column(Integer, default=0)
    config: Mapped[str | None] = mapped_column(Text)  # JSON
    remote_id: Mapped[int] = mapped_column(Integer, default=0)


# ---- 导航 / 页面 / 重定向 ----

class ShopMenu(TimestampMixin, Base):
    __tablename__ = "shop_menu"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    s_id: Mapped[int | None] = mapped_column(BigInteger)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    can_delete: Mapped[int] = mapped_column(Integer, default=1)


class ShopMenuItem(TimestampMixin, Base):
    __tablename__ = "shop_menu_item"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    menu_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop_menu.id"))
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    parent_id: Mapped[int] = mapped_column(BigInteger, default=0)
    url_type: Mapped[int] = mapped_column(Integer, default=0)
    url_value: Mapped[str | None] = mapped_column(String(255))
    object_id: Mapped[int] = mapped_column(BigInteger, default=0)
    object_title: Mapped[str | None] = mapped_column(String(255))
    open_new: Mapped[int] = mapped_column(Integer, default=2)
    is_hidden: Mapped[int] = mapped_column(Integer, default=2)
    level: Mapped[int] = mapped_column(Integer, default=1)
    position: Mapped[int] = mapped_column(Integer, default=0)


class ShopPage(TimestampMixin, Base):
    __tablename__ = "shop_page"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    handle: Mapped[str] = mapped_column(String(128), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    meta_title: Mapped[str | None] = mapped_column(String(255))
    body_html: Mapped[str | None] = mapped_column(Text)
    template_type: Mapped[str | None] = mapped_column(String(64))
    is_title_show: Mapped[int] = mapped_column(Integer, default=1)
    translate_type: Mapped[int] = mapped_column(Integer, default=3)


class ShopRedirect(TimestampMixin, Base):
    __tablename__ = "shop_redirect"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    redirect_type: Mapped[str] = mapped_column(String(32), nullable=False)
    from_path: Mapped[str] = mapped_column(String(255), nullable=False)
    to_path: Mapped[str] = mapped_column(String(255), nullable=False)


# ---- 商品 ----

class Product(TimestampMixin, Base):
    __tablename__ = "product"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    spu: Mapped[str | None] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    sub_title: Mapped[str | None] = mapped_column(String(255))
    body_html: Mapped[str | None] = mapped_column(Text)
    status: Mapped[int] = mapped_column(Integer, default=1)
    type: Mapped[int] = mapped_column(Integer, default=1)
    vendor: Mapped[str | None] = mapped_column(String(64))
    is_tax: Mapped[int] = mapped_column(Integer, default=2)
    meta_title: Mapped[str | None] = mapped_column(String(255))
    meta_keywords: Mapped[str | None] = mapped_column(String(255))
    meta_description: Mapped[str | None] = mapped_column(Text)
    sku_formula: Mapped[str | None] = mapped_column(String(64))
    inventory_police: Mapped[int] = mapped_column(Integer, default=2)
    collection_ids: Mapped[str | None] = mapped_column(Text)  # JSON
    label_ids: Mapped[str | None] = mapped_column(Text)  # JSON
    tags: Mapped[str | None] = mapped_column(Text)  # JSON
    options: Mapped[str | None] = mapped_column(Text)  # JSON
    deleted: Mapped[int] = mapped_column(Integer, default=0)


class ProductVariant(TimestampMixin, Base):
    __tablename__ = "product_variant"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    product_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("product.id"))
    title: Mapped[str | None] = mapped_column(String(255))
    price: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    compare_at_price: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    cost_price: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    sku: Mapped[str | None] = mapped_column(String(64))
    barcode: Mapped[str | None] = mapped_column(String(64))
    qty: Mapped[int] = mapped_column(Integer, default=0)
    gram: Mapped[int] = mapped_column(Integer, default=0)
    weight: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    weight_unit: Mapped[str] = mapped_column(String(8), default="g")
    option1: Mapped[str | None] = mapped_column(String(64))
    option2: Mapped[str | None] = mapped_column(String(64))
    option3: Mapped[str | None] = mapped_column(String(64))
    image_id: Mapped[int | None] = mapped_column(BigInteger)
    position: Mapped[int] = mapped_column(Integer, default=0)
    buy_min_count: Mapped[int] = mapped_column(Integer, default=0)


class ProductImage(TimestampMixin, Base):
    __tablename__ = "product_image"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("product.id"))
    image_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0)


class ImageMedia(TimestampMixin, Base):
    __tablename__ = "image_media"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    path: Mapped[str] = mapped_column(String(255), nullable=False)
    group_type: Mapped[str] = mapped_column(String(64), nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    ratio: Mapped[str | None] = mapped_column(String(16))


# ---- 集合 ----

class Collection(TimestampMixin, Base):
    __tablename__ = "collection"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    handle: Mapped[str] = mapped_column(String(128), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body_html: Mapped[str | None] = mapped_column(Text)
    meta_title: Mapped[str | None] = mapped_column(String(255))
    meta_description: Mapped[str | None] = mapped_column(Text)
    template_type: Mapped[str | None] = mapped_column(String(64))
    type: Mapped[int] = mapped_column(Integer, default=1)
    automated_type: Mapped[int] = mapped_column(Integer, default=1)
    automated_rules: Mapped[str | None] = mapped_column(Text)  # JSON
    filter_attrs: Mapped[str | None] = mapped_column(Text)  # JSON


# ---- 客户 ----

class Customer(TimestampMixin, Base):
    __tablename__ = "customer"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    first_name: Mapped[str | None] = mapped_column(String(64))
    last_name: Mapped[str | None] = mapped_column(String(64))
    email: Mapped[str | None] = mapped_column(String(128))
    phone: Mapped[str | None] = mapped_column(String(32))
    number_code: Mapped[str | None] = mapped_column(String(8))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    accepts_marketing: Mapped[int] = mapped_column(Integer, default=2)
    status: Mapped[int] = mapped_column(Integer, default=1)


# ---- 优惠券 ----

class Coupon(TimestampMixin, Base):
    __tablename__ = "coupon"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    is_campaign: Mapped[int] = mapped_column(Integer, default=2)
    status: Mapped[int] = mapped_column(Integer, default=1)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    value_type: Mapped[int] = mapped_column(Integer, default=2)
    value: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    usage_count_per_customer: Mapped[int] = mapped_column(Integer, default=0)
    usage_limit: Mapped[int] = mapped_column(Integer, default=0)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime)
    product_selection_type: Mapped[int] = mapped_column(Integer, default=1)
    entitled_product_ids: Mapped[str | None] = mapped_column(Text)  # JSON
    entitled_collection_ids: Mapped[str | None] = mapped_column(Text)  # JSON
    minimum_requirements_type: Mapped[int] = mapped_column(Integer, default=1)
    prerequisite_subtotal: Mapped[float | None] = mapped_column(Numeric(12, 2))
    prerequisite_quantity: Mapped[int | None] = mapped_column(Integer)
    copywriting: Mapped[str | None] = mapped_column(Text)  # JSON
    is_product_page_show: Mapped[int] = mapped_column(Integer, default=1)
    deleted: Mapped[int] = mapped_column(Integer, default=0)


# ---- 订单 ----

class Order(TimestampMixin, Base):
    __tablename__ = "order"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    customer_id: Mapped[int | None] = mapped_column(BigInteger)
    order_number: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # 财务/支付状态：1 待付款 2 已付款 3 部分退款 4 已退款 5 已取消
    payment_status: Mapped[int] = mapped_column(Integer, default=1)
    # 履约状态：1 未履约 2 部分履约 3 已履约
    fulfillment_status: Mapped[int] = mapped_column(Integer, default=1)
    # 兼容旧字段（总状态），由 payment_status + fulfillment_status 推导，保留以便前端过渡
    status: Mapped[int] = mapped_column(Integer, default=1)
    currency: Mapped[str] = mapped_column(String(16), default="USD")
    total_amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    paid_amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    refunded_amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    items: Mapped[str | None] = mapped_column(Text)  # JSON
    billing_address: Mapped[str | None] = mapped_column(Text)  # JSON
    shipping_address: Mapped[str | None] = mapped_column(Text)  # JSON
    shipping_method: Mapped[str | None] = mapped_column(String(64))
    payment_method: Mapped[str | None] = mapped_column(String(64))


# ---- 退款单（独立实体，支持部分/多次退款） ----

class OrderRefund(TimestampMixin, Base):
    __tablename__ = "order_refund"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    order_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("order.id"))
    refund_number: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    amount: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    reason: Mapped[str | None] = mapped_column(Text)
    # 退款状态：1 处理中 2 已退款 3 失败
    status: Mapped[int] = mapped_column(Integer, default=1)
    gateway_refund_id: Mapped[str | None] = mapped_column(String(128))


# ---- 评论 ----

class ProductReview(TimestampMixin, Base):
    __tablename__ = "product_review"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    product_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    customer_id: Mapped[int | None] = mapped_column(BigInteger)
    stars: Mapped[int] = mapped_column(Integer, default=5)
    content: Mapped[str | None] = mapped_column(Text)
    status: Mapped[int] = mapped_column(Integer, default=1)


# ---- 插件 ----

class Addon(TimestampMixin, Base):
    __tablename__ = "addon"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    identity: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    addons_type: Mapped[int] = mapped_column(Integer, default=1)
    img: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[int] = mapped_column(Integer, default=1)


class ShopAddon(TimestampMixin, Base):
    __tablename__ = "shop_addon"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"))
    addon_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("addon.id"))
    enabled: Mapped[int] = mapped_column(Integer, default=1)
    config: Mapped[str | None] = mapped_column(Text)  # JSON

