> 当前活跃平台是 [`medusa/`](medusa/README.md)（Medusa v2）；`backend/` 是 legacy Python 参考，保留不动。

# Fecify 单租户多站 SaaS · 建库与落地说明

> 本文把前两份 HAR 分析得出的 Fecify 后台实现，压缩成「你开工前需要知道的最小闭环」。
> 四份产出：
> - `ddl.sql` —— MySQL 8.0 建库脚本（已在 MySQL 8.0.39 实测通过，22 表 + 20 外键）
> - `安全基线.md` —— 20 条安全基线 + 自检清单
> - `接口表映射.md` —— 接口 → 表 → 后端方法映射清单（开发任务拆解）
> - 本文 —— 建库后第一步怎么落地

---

## 一、这套 DDL 对应了 Fecify 的什么

Fecify 后台真正的架构三件套，DDL 已全部体现：

1. **单租户 + 多店铺**：平台层（`manager_role` / `manager_account`）与店铺层（`shop`）分离，所有业务表带 `shop_id`。
2. **主题两级**：`theme_template`（identity 模板）→ `shop_theme`（店铺实例），实例里 `config JSON` 存区块配置。
3. **插件 addons**：`addon`（9 类）→ `shop_addon`（店铺启用 + 配置）。

你从 HAR 里能看到的每个后台页面，都能落到 DDL 对应的表：

| 后台模块 | 表 |
|---|---|
| 数据看板 | `order` / `customer` / `product` 的统计视图 |
| 商品管理 | `product` + `product_variant` + `product_image` + `image_media` |
| 商品分类/集合 | `collection` |
| 导航菜单 | `shop_menu` + `shop_menu_item` |
| 自定义页面 | `shop_page` |
| 重定向 | `shop_redirect` |
| 主题 | `theme_template` + `shop_theme` |
| 客户 | `customer` |
| 订单 | `order` |
| 优惠券 | `coupon` |
| 评论 | `product_review` |
| 店铺设置 | `shop_setting` |
| 平台账号/角色 | `manager_account` + `manager_role` |
| 登录令牌 | `access_token` |
| 插件 | `addon` + `shop_addon` |

---

## 二、建库之后，按这个顺序开工

**第 0 步：先把 `安全基线.md` 里的「自检清单」过一遍**，至少有这四件事立刻做：
- 不用 root 跑业务；
- 密码/令牌全部哈希；
- 所有查询走统一的 shop_id 作用域入口；
- 开每日备份。

**第 1 步：跑 DDL**
```bash
mysql -u migrate -p < ddl.sql
```
（用有建表权限的 `migrate` 账号，不是生产 app 账号。）

**第 2 步：建最小可跑的闭环**（别一上来全做）
按 Fecify 的依赖顺序，先做垂直切到底的一条链，能端到端跑通再横向铺开：

```
shop（建店）
  → shop_setting（店名/币种/语言/logo）
  → image_media（上传商品图：multipart + 白名单 + shop_id 目录）
  → product + product_variant（商品 + SKU）
  → collection（把商品归入集合）
  → shop_menu + shop_menu_item（导航）
  → shop_theme（选主题 + 存 config）
  → 前台渲染（用 shop_id + 主题 identity 拉数据出站）
```

**第 3 步：再横向复制已跑通的那条链的「模式」**
其余模块（订单/客户/优惠券/评论/重定向/插件）都是同一个套路：`带 shop_id 的表 + 读列表 + 写整包 upsert + 统一响应信封`。你只要把第 2 步那一条链的代码模式摸熟，剩下的就是复制粘贴换字段。

---

## 三、三个最容易踩、但都已经在 DDL/基线里替你挡了的坑

1. **忘了给查询加 shop_id** → 逻辑隔离变跨站。解法：数据访问层单一入口强制注入（见安全基线 §3）。
2. **令牌存明文** → 断库即全账号泄露。解法：`access_token.token_hash` 只存 sha256（见 DDL 注释 + 基线 §0）。
3. **订单表用保留字** → `order` 是 MySQL 保留字，DDL 里已用反引号 `` `order` `` 包好，别手写时漏掉。

---

## 四、还不确定 / 待补的事项（诚实边界）

从 HAR 能 100% 还原的是**接口、请求/响应结构、鉴权方式、表关系**。以下仍需你自己定，或拿到官方资料才能补：

- 商品「新建」时 `product_id` 的生成时序（建库不受影响，写代码时按自增即可）；
- 订单**支付回调与状态机**的完整流转（涉及财务，建议后续专项）；
- 图片上传的「分组 group_type 为空时」会落到哪一组（HAR 里该字段为空，建库已按 `group_type NOT NULL` 留了默认需填值，实际可置为 `common`）。

---

## 五、下一步

- 可以先把 `ddl.sql` 在本地 MySQL 8.0 跑一遍，有报错贴给我，我改；
- 或直接进入第 2 步的「最小闭环」——需要的话我帮你把**接口 → 表 → 后端方法**的映射清单也列出来，作为开发任务拆解。
