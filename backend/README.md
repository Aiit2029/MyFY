# Fecify Backend

单租户多站 SaaS 后端骨架（FastAPI + SQLAlchemy + MySQL 8.0）。

## 目录结构

```
app/
├── main.py                 # FastAPI 入口
├── core/
│   ├── config.py           # pydantic-settings 配置
│   └── security.py         # access-token 签发/校验
├── db/
│   ├── session.py          # engine / SessionLocal / get_db
│   └── init_db.py          # 建表 + seed
├── models/
│   └── entities.py         # SQLAlchemy 模型（22 张表，对齐 ddl.sql）
├── schemas/
│   └── common.py           # 统一响应信封
└── api/v1/
    ├── router.py
    └── endpoints/
        ├── auth.py         # 登录
        ├── settings.py     # 店铺设置
        ├── image.py        # 图片上传/列表
        ├── product.py      # 商品整包保存
        ├── customer.py     # 客户
        ├── coupon.py       # 优惠券
        ├── order.py        # 订单
        ├── menu.py         # 导航菜单
        ├── theme.py        # 主题
        ├── content.py      # 页面/重定向（list/save/delete）
        ├── system.py       # 支付/配送/税/搜索（持久化到 shop_setting.system_config）
        └── misc.py         # 集合/评论/重定向/插件
```

## 已实现（22 张表 + 核心接口）

| 模块 | 表 | 接口 |
|---|---|---|
| 平台 | manager_role / manager_account / access_token | 登录派发 token |
| 店铺 | shop / shop_setting | get/set |
| 主题 | theme_template / shop_theme | add/delete/publish/list |
| 导航 | shop_menu / shop_menu_item | list/save |
| 页面/重定向 | shop_page / shop_redirect | list/save/delete |
| 商品 | product / product_variant / product_image | save/list |
| 图片 | image_media | upload/list/group-list |
| 集合 | collection | create/list/update/delete |
| 客户 | customer | create/list/delete |
| 优惠券 | coupon | create/list/delete/生成码 |
| 订单 | order | list/pending |
| 评论 | product_review | list/update |
| 插件 | addon / shop_addon | list |
| 系统配置 | shop_setting.system_config | payment/shipping/tax/search list+save |

## 快速开始

```powershell
# 1. 建库
mysql -u root -proot -e "CREATE DATABASE IF NOT EXISTS fecify CHARACTER SET utf8mb4;"

# 2. 装依赖（含 dev 测试依赖）
uv sync --extra dev

# 3. 建表 + seed（读 backend/.env 里的 DB_* 配置）
uv run python -m app.db.init_db

# 4. 启动
uv run uvicorn app.main:app --reload --port 8000

# 5. 跑测试
uv run python -m pytest -q
```

## 注意

- 数据库连接读 `backend/.env`（`DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`），本机 root 密码已写入该文件，仅限本地开发。
- `security.py` 的 `jwt_secret` 与 `init_db.py` 的 seed 测试密码均需在生产替换。
- 鉴权走 `access-token` 头（兼容 `Authorization: Bearer`），响应信封 `{"code":200,"data":...,"message":"success"}`。
