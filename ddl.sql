-- =====================================================================
-- Fecify 单租户多站 SaaS 平台 · MySQL 8.0 建库脚本
-- 依据：对某电商 SaaS 后台两份 HAR（读 64 接口 + 写 28 接口）
--       的请求/响应结构还原，非官方 DDL。
-- 约束约定：所有店铺级业务表带 shop_id；主题采用「模板 identity + 实例」两级；
--           写操作按 Fecify 的「整包 upsert」风格设计，故多张表允许 JSON 冗余。
-- 字符集 utf8mb4 / 引擎 InnoDB / 外键 WHERE 有 `ON DELETE CASCADE` 时才真正级联。
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- 平台层（租户级，不随店铺变化）
-- ---------------------------------------------------------------------

-- 平台运营角色
CREATE TABLE IF NOT EXISTS manager_role (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(64)  NOT NULL COMMENT '角色名，如 管理员 / 网站运营_ERP',
  permissions JSON         NULL COMMENT '权限点集合（菜单/按钮级）',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='平台运营角色';

-- 平台运营账号（一个租户下的多个运营人员）
CREATE TABLE IF NOT EXISTS manager_account (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username        VARCHAR(64) NOT NULL,
  nickname        VARCHAR(64) NULL,
  password_hash   VARCHAR(255) NOT NULL COMMENT '只存 bcrypt/argon2 哈希，绝不存明文',
  status          TINYINT NOT NULL DEFAULT 1 COMMENT '1 启用 2 停用',
  type            TINYINT NOT NULL DEFAULT 3 COMMENT '账号类型（3=普通运营）',
  role_id         BIGINT UNSIGNED NULL,
  permission_type TINYINT NOT NULL DEFAULT 2 COMMENT '权限类型',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_username (username),
  KEY idx_role (role_id),
  CONSTRAINT fk_account_role FOREIGN KEY (role_id) REFERENCES manager_role(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='平台运营账号';

-- 登录令牌（access-token 机制：登录后派发，前端每个请求带 access-token 头）
CREATE TABLE IF NOT EXISTS access_token (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_id  BIGINT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL COMMENT '令牌的 sha256，库内不存明文令牌',
  client_type TINYINT NOT NULL DEFAULT 10 COMMENT '10=后台 manager',
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_token_hash (token_hash),
  KEY idx_account (account_id),
  KEY idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='access-token 会话令牌';

-- ---------------------------------------------------------------------
-- 店铺层（多站核心：一个租户 + N 个 shop）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS shop (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_type     TINYINT NOT NULL DEFAULT 10 COMMENT '10=B2C 20=B2B',
  name          VARCHAR(128) NOT NULL,
  handle        VARCHAR(128) NULL COMMENT '店铺唯一标识/域名前缀',
  domain        VARCHAR(255) NULL COMMENT '独立域名（多站各自域名）',
  status        TINYINT NOT NULL DEFAULT 1 COMMENT '1 正常 2 关闭',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_handle (handle),
  KEY idx_domain (domain)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='店铺（多站）';

-- 店铺基本设置（对应 system/basic/get + system/basic/set）
CREATE TABLE IF NOT EXISTS shop_setting (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id         BIGINT UNSIGNED NOT NULL,
  site_name       VARCHAR(128) NOT NULL,
  site_logo       VARCHAR(255) NULL,
  site_ico        VARCHAR(255) NULL,
  site_email      VARCHAR(128) NULL,
  language        VARCHAR(16)  NOT NULL DEFAULT 'en',
  currency        VARCHAR(16)  NOT NULL DEFAULT 'USD',
  timezone        VARCHAR(64)  NOT NULL DEFAULT 'UTC',
  order_number_prefix VARCHAR(32) NULL COMMENT '订单号前缀',
  order_number_suffix VARCHAR(32) NULL,
  handle_type     TINYINT NOT NULL DEFAULT 2,
  order_guest_query TINYINT NOT NULL DEFAULT 1,
  product_search_like_type VARCHAR(16) NULL,
  product_search_type VARCHAR(16) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_shop (shop_id),
  CONSTRAINT fk_setting_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='店铺基本设置';

-- ---------------------------------------------------------------------
-- 主题（两级：模板 theme_template + 店铺实例 shop_theme）
-- ---------------------------------------------------------------------

-- 主题模板（identity 是全局唯一的模板标识）
CREATE TABLE IF NOT EXISTS theme_template (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  identity    VARCHAR(64) NOT NULL COMMENT 'new_default_theme / default_theme / theme_b2c_* 等',
  name        VARCHAR(128) NOT NULL,
  description TEXT NULL,
  img         VARCHAR(255) NULL,
  -- 主题支持的 section 区块列表（对标 Liquid sections）
  sections    JSON NULL COMMENT '["annoucement","header","slider","collection-list",...]',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_identity (identity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='主题模板（identity 级）';

-- 店铺主题实例（每店可从模板生成多个实例，各自改配置）
CREATE TABLE IF NOT EXISTS shop_theme (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  identity      VARCHAR(64) NOT NULL COMMENT '对应 theme_template.identity',
  name          VARCHAR(128) NULL COMMENT '实例名，如 cong',
  is_default    TINYINT NOT NULL DEFAULT 2 COMMENT '1 默认 2 非默认',
  type          TINYINT NOT NULL DEFAULT 0,
  -- 主题配置（各 section 的 settings，整包存 JSON，对应 diy 编辑）
  config        JSON NULL,
  remote_id     INT NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop (shop_id),
  KEY idx_identity (identity),
  CONSTRAINT fk_theme_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='店铺主题实例';

-- ---------------------------------------------------------------------
-- 导航菜单 + 页面 + 重定向
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS shop_menu (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  s_id        BIGINT UNSIGNED NULL,
  name        VARCHAR(128) NOT NULL,
  can_delete  TINYINT NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop (shop_id),
  CONSTRAINT fk_menu_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导航菜单';

-- 菜单项（树形：parent_id + level + position；url_type 枚举见注释）
CREATE TABLE IF NOT EXISTS shop_menu_item (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NOT NULL,
  menu_id      BIGINT UNSIGNED NOT NULL,
  name         VARCHAR(128) NOT NULL,
  parent_id    BIGINT UNSIGNED NOT NULL DEFAULT 0,
  url_type     TINYINT NOT NULL DEFAULT 0 COMMENT '0分组/空 1首页 2商品 3集合 6页面',
  url_value    VARCHAR(255) NULL,
  object_id    BIGINT UNSIGNED NOT NULL DEFAULT 0,
  object_title VARCHAR(255) NULL,
  open_new     TINYINT NOT NULL DEFAULT 2,
  is_hidden    TINYINT NOT NULL DEFAULT 2,
  level        INT NOT NULL DEFAULT 1,
  position     INT NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_menu (menu_id),
  KEY idx_parent (parent_id),
  KEY idx_shop (shop_id),
  CONSTRAINT fk_menuitem_menu FOREIGN KEY (menu_id) REFERENCES shop_menu(id) ON DELETE CASCADE,
  CONSTRAINT fk_menuitem_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='导航菜单项';

CREATE TABLE IF NOT EXISTS shop_page (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id        BIGINT UNSIGNED NOT NULL,
  handle         VARCHAR(128) NOT NULL COMMENT 'URL handle',
  title          VARCHAR(255) NOT NULL,
  meta_title     VARCHAR(255) NULL,
  body_html      MEDIUMTEXT NULL COMMENT '页面正文（富文本）',
  template_type  VARCHAR(64) NULL,
  is_title_show  TINYINT NOT NULL DEFAULT 1,
  translate_type TINYINT NOT NULL DEFAULT 3,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_shop_handle (shop_id, handle),
  CONSTRAINT fk_page_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='自定义页面';

CREATE TABLE IF NOT EXISTS shop_redirect (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  redirect_type VARCHAR(32) NOT NULL,
  from_path   VARCHAR(255) NOT NULL,
  to_path     VARCHAR(255) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop (shop_id),
  CONSTRAINT fk_redirect_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='URL 重定向';

-- ---------------------------------------------------------------------
-- 商品（product + SKU variant + 图片 image）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS product (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id        BIGINT UNSIGNED NOT NULL,
  spu            VARCHAR(64) NULL,
  title          VARCHAR(255) NOT NULL,
  sub_title      VARCHAR(255) NULL,
  body_html      MEDIUMTEXT NULL,
  status         TINYINT NOT NULL DEFAULT 1,
  type           TINYINT NOT NULL DEFAULT 1,
  vendor         VARCHAR(64) NULL,
  is_tax         TINYINT NOT NULL DEFAULT 2,
  meta_title     VARCHAR(255) NULL,
  meta_keywords  VARCHAR(255) NULL,
  meta_description TEXT NULL,
  -- SKU 自动生成公式（如 {SPU}-{NUM}）
  sku_formula    VARCHAR(64) NULL,
  inventory_police TINYINT NOT NULL DEFAULT 2,
  collection_ids JSON NULL COMMENT '所属集合 id 数组',
  label_ids      JSON NULL,
  tags           JSON NULL,
  options        JSON NULL COMMENT '变体选项轴定义',
  deleted        TINYINT NOT NULL DEFAULT 0 COMMENT '软删回收站标志',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop (shop_id),
  KEY idx_spu (spu),
  KEY idx_title (title),
  CONSTRAINT fk_product_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品（SPU）';

-- SKU 变体（对应 product/manage/save 请求体里的 variants[]）
CREATE TABLE IF NOT EXISTS product_variant (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id           BIGINT UNSIGNED NOT NULL,
  product_id        BIGINT UNSIGNED NOT NULL,
  title             VARCHAR(255) NULL,
  price             DECIMAL(12,2) NOT NULL DEFAULT 0,
  compare_at_price  DECIMAL(12,2) NOT NULL DEFAULT 0,
  cost_price        DECIMAL(12,2) NOT NULL DEFAULT 0,
  sku               VARCHAR(64) NULL,
  barcode           VARCHAR(64) NULL,
  qty               INT NOT NULL DEFAULT 0 COMMENT '库存',
  gram              INT NOT NULL DEFAULT 0,
  weight            DECIMAL(10,2) NOT NULL DEFAULT 0,
  weight_unit       VARCHAR(8) NOT NULL DEFAULT 'g',
  option1           VARCHAR(64) NULL,
  option2           VARCHAR(64) NULL,
  option3           VARCHAR(64) NULL,
  image_id          BIGINT UNSIGNED NULL,
  position          INT NOT NULL DEFAULT 0,
  buy_min_count     INT NOT NULL DEFAULT 0,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sku (shop_id, sku),
  KEY idx_product (product_id),
  CONSTRAINT fk_variant_product FOREIGN KEY (product_id) REFERENCES product(id) ON DELETE CASCADE,
  CONSTRAINT fk_variant_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品 SKU 变体';

-- 商品图片（复用图片表 image_media；此处记录与商品的关系及排序）
CREATE TABLE IF NOT EXISTS product_image (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id  BIGINT UNSIGNED NOT NULL,
  image_id    BIGINT UNSIGNED NOT NULL COMMENT '指向 image_media.id',
  position    INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_product (product_id),
  CONSTRAINT fk_pimage_product FOREIGN KEY (product_id) REFERENCES product(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品图片关联';

-- ---------------------------------------------------------------------
-- 图片媒体库（对应 image/upload-image + image/list + image/group-list）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS image_media (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(255) NOT NULL COMMENT '原文件名',
  path        VARCHAR(255) NOT NULL COMMENT '存储路径，如 /product/174/image/...',
  group_type  VARCHAR(64) NOT NULL COMMENT 'product/category/editor/diy/common/custom_*',
  width       INT NULL,
  height      INT NULL,
  ratio       VARCHAR(16) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop_group (shop_id, group_type),
  KEY idx_path (path),
  CONSTRAINT fk_image_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='图片媒体库';

-- ---------------------------------------------------------------------
-- 集合（collection，含自动化规则 automated_rules）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS collection (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id         BIGINT UNSIGNED NOT NULL,
  handle          VARCHAR(128) NOT NULL,
  title           VARCHAR(255) NOT NULL,
  body_html       MEDIUMTEXT NULL,
  meta_title      VARCHAR(255) NULL,
  meta_description TEXT NULL,
  template_type   VARCHAR(64) NULL COMMENT 'collection.grid-2-columns 等',
  type            TINYINT NOT NULL DEFAULT 1,
  automated_type  TINYINT NOT NULL DEFAULT 1 COMMENT '1 手动 2 自动',
  automated_rules JSON NULL COMMENT '自动集合规则',
  filter_attrs    JSON NULL COMMENT '筛选属性 price/vendor/availability',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_shop_handle (shop_id, handle),
  CONSTRAINT fk_collection_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品集合';

-- ---------------------------------------------------------------------
-- 客户
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS customer (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id           BIGINT UNSIGNED NOT NULL,
  first_name        VARCHAR(64) NULL,
  last_name         VARCHAR(64) NULL,
  email             VARCHAR(128) NULL,
  phone             VARCHAR(32) NULL,
  number_code       VARCHAR(8) NULL COMMENT '国际区号，如 65',
  password_hash     VARCHAR(255) NULL,
  accepts_marketing TINYINT NOT NULL DEFAULT 2,
  status            TINYINT NOT NULL DEFAULT 1,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shop (shop_id),
  KEY idx_email (email),
  CONSTRAINT fk_customer_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='客户';

-- ---------------------------------------------------------------------
-- 优惠券
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS coupon (
  id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id                 BIGINT UNSIGNED NOT NULL,
  is_campaign             TINYINT NOT NULL DEFAULT 2,
  status                  TINYINT NOT NULL DEFAULT 1,
  title                   VARCHAR(255) NOT NULL,
  code                    VARCHAR(64) NOT NULL,
  value_type              TINYINT NOT NULL DEFAULT 2 COMMENT '1 固定 2 百分比',
  value                   DECIMAL(12,2) NOT NULL DEFAULT 0,
  usage_count_per_customer INT NOT NULL DEFAULT 0,
  usage_limit             INT NOT NULL DEFAULT 0,
  starts_at               DATETIME NULL,
  ends_at                 DATETIME NULL,
  product_selection_type  TINYINT NOT NULL DEFAULT 1,
  entitled_product_ids    JSON NULL,
  entitled_collection_ids JSON NULL,
  minimum_requirements_type TINYINT NOT NULL DEFAULT 1,
  prerequisite_subtotal    DECIMAL(12,2) NULL,
  prerequisite_quantity    INT NULL,
  copywriting             JSON NULL COMMENT '样式配色',
  is_product_page_show    TINYINT NOT NULL DEFAULT 1,
  deleted                 TINYINT NOT NULL DEFAULT 0,
  created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_code (shop_id, code),
  KEY idx_shop (shop_id),
  CONSTRAINT fk_coupon_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='优惠券';

-- ---------------------------------------------------------------------
-- 订单（简化，含状态机）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `order` (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  customer_id   BIGINT UNSIGNED NULL,
  order_number  VARCHAR(64) NOT NULL COMMENT '前缀+序号，如 cyq...',
  status        TINYINT NOT NULL DEFAULT 1 COMMENT '状态机（待付款/待发货/已完成/取消/退款等）',
  currency      VARCHAR(16) NOT NULL DEFAULT 'USD',
  total_amount  DECIMAL(12,2) NOT NULL DEFAULT 0,
  items         JSON NULL COMMENT '订单行（商品/SKU/数量/单价快照）',
  billing_address JSON NULL,
  shipping_address JSON NULL,
  shipping_method VARCHAR(64) NULL,
  payment_method  VARCHAR(64) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_order_number (order_number),
  KEY idx_shop (shop_id),
  KEY idx_customer (customer_id),
  KEY idx_status (status),
  CONSTRAINT fk_order_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='订单';

-- ---------------------------------------------------------------------
-- 评论
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS product_review (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  stars       TINYINT NOT NULL DEFAULT 5,
  content     TEXT NULL,
  status      TINYINT NOT NULL DEFAULT 1 COMMENT '1 待审 2 通过 3 拒绝',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_product (product_id),
  KEY idx_shop (shop_id),
  CONSTRAINT fk_review_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商品评论';

-- ---------------------------------------------------------------------
-- 插件 / 应用（addons）
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS addon (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  identity    VARCHAR(64) NOT NULL COMMENT '插件标识',
  name        VARCHAR(128) NOT NULL,
  description TEXT NULL,
  addons_type TINYINT NOT NULL DEFAULT 1 COMMENT '1基础 2功能 3营销 5同步 7模板 8行业 9支付 10物流 11AI',
  img         VARCHAR(255) NULL,
  status      TINYINT NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_identity (identity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='插件/应用';

-- 店铺启用插件
CREATE TABLE IF NOT EXISTS shop_addon (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  addon_id    BIGINT UNSIGNED NOT NULL,
  enabled     TINYINT NOT NULL DEFAULT 1,
  config      JSON NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_shop_addon (shop_id, addon_id),
  CONSTRAINT fk_saddon_shop FOREIGN KEY (shop_id) REFERENCES shop(id) ON DELETE CASCADE,
  CONSTRAINT fk_saddon_addon FOREIGN KEY (addon_id) REFERENCES addon(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='店铺已启用插件';

-- =====================================================================
-- 核心索引补充（多站查询最常见的是 shop_id + 时间/状态）
-- =====================================================================

SET FOREIGN_KEY_CHECKS = 1;
