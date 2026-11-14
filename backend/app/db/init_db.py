"""建表与 seed 脚本：根据 ORM 模型建表，并写入测试管理员、店铺、主题模板、插件样本。"""
import bcrypt

from app.db.session import Base, SessionLocal, engine
from app.models import *  # noqa: F401,F403  确保模型注册到 Base.metadata
from app.models import (
    Addon,
    ManagerAccount,
    ManagerRole,
    Shop,
    ShopSetting,
    ThemeTemplate,
)


def main():
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        # seed：角色 + 管理员
        if db.query(ManagerRole).count() == 0:
            role = ManagerRole(name="管理员")
            db.add(role)
            db.flush()
            acct = ManagerAccount(
                username="admin",
                nickname="admin",
                password_hash=bcrypt.hashpw(b"admin123", bcrypt.gensalt()).decode(),
                role_id=role.id,
            )
            db.add(acct)

        # 店铺 + 设置
        if db.query(Shop).count() == 0:
            shop = Shop(name="测试店铺", handle="test", shop_type=10)
            db.add(shop)
            db.flush()
            db.add(ShopSetting(shop_id=shop.id, site_name="测试店铺", language="en", currency="USD"))

        # 主题模板样本
        if db.query(ThemeTemplate).count() == 0:
            db.add_all([
                ThemeTemplate(
                    identity="new_default_theme",
                    name="B2C New Mirox 模板",
                    description="重构后支持 liquid 模板开发的新模板",
                    sections='["annoucement","header","slider","collection-list","product-tabs","footer"]',
                ),
                ThemeTemplate(
                    identity="default_theme",
                    name="默认模板",
                    sections='["header","slider","footer"]',
                ),
            ])

        # 插件样本
        if db.query(Addon).count() == 0:
            db.add_all([
                Addon(identity="customervip", name="会员", addons_type=3),
                Addon(identity="offlinepay", name="线下支付", addons_type=9),
                Addon(identity="seo", name="SEO", addons_type=2),
            ])

        db.commit()
        print("建表 + seed 完成")
    finally:
        db.close()


if __name__ == "__main__":
    main()

