# 目录发布核验与审计 v1

## 能力边界：不是结账上线许可

此增量提供后台API的 **预检 → 操作员证明审核 → 另一账号确认目录发布 → 审计下架**。规则版本为 `publication-v1`，证据scope必须为 `catalog-only-no-checkout`。

“发布”在此表示数据库目录状态从草稿0/下架2变为1，并生成审计事件；**没有新增公开商城、购物车、支付、税务计算器或物流渠道，没有发布管理UI，也没有认证外部事实正确性**。`inventory.mode=single-location-no-backorders` 和 `fulfillment.mode=manual` 是证明范围及本地一致性要求，不代表已实现库存扣减/预留或订单履约引擎。

所有返回/审计说明应按 `operator-attestation-not-external-verification` 理解。系统不请求证据URL，不猜币种，不生成真实业务凭据；测试中的 `synthetic-*` 引用不能用于真实业务。

## 已决定的默认规则

- 不修改原导入策略 `publication_blocked=true`，也不能通过普通商品save、修改manifest或接受导入警告解除隔离。
- 必须有同店唯一的版本化导入来源及来源文件hash，完整审核快照绑定来源manifest、商品、所有规格、本地规则及店铺版本计数。
- 不接受媒体关联：本版本必须没有商品图片关联和规格image_id；来源图片只能通过证据明确排除。图片迁移功能仍独立，已发布商品不得迁移图片，应先审计下架。媒体发布及公开分发另属后续能力。
- 目录发布后禁止普通save原地修改或直接下架导入商品；店内有已发布导入商品时，阻止基本设置及支付/配送/税务/搜索配置改写。先审计下架，再修改，再重新审核。
- 审核人与发布人必须是不同账号。目录下架仅需独立withdraw权限，不要求先修复坏掉的商品内容或配置，便于止损；但仍需完整有效的发布事件谱系。

## 权限模型（不自动授权现有账号）

除登录JWT的shop scope外，每次操作还从数据库重新检查启用的账号、当前角色、`shop_ids`及publication动作scope。缺失/畸形/空数组全部拒绝403，不能用布尔值冒充店铺ID。发布时也重新检查审核人的账号与权限是否仍有效。

角色permissions的示例结构（**示例，不是本轮已给现有用户配置**）：

```json
{
  "shop_ids": [1],
  "publication": {
    "review": [1],
    "read": [1]
  }
}
```

第二个独立账号可按最小权限获得 `publish`、`withdraw`、`read`，每项值均为允许的正整数shop ID列表。默认seed角色没有这些权限；本轮没有提供或执行生产授权脚本。

| 动作 | 额外实时权限 |
| --- | --- |
| preview、review | review |
| publish | publish；还检查原审核人当前review权限，且两账号不能相同 |
| withdraw | withdraw |
| audit | read |

## API流程

均为POST，默认前缀 `/apimanager/api/product/publication/`，查询参数 `shop_id`，使用现有access-token/Bearer鉴权。响应沿用 `ok(data)` 信封。

### 1. preview

请求 `{"product_id":123}`。返回 `snapshot`、`snapshot_digest`、`blockers`、`can_review`、`required_categories`、规则版本与15分钟审核有效时长。预检不创建审核，也不联网。

必须满足：

- 店铺有效、商品未删除且为草稿0/下架2；标题非空，描述已经规范化为安全HTML段落。
- 三位大写币种代码；显式库存跟踪 `inventory_police=1`；本地税模式 `is_tax` 为1或2。
- 1–100个同店规格，SKU非空/无首尾空白/casefold唯一，且不与店内其他规格冲突。
- 价格为有限正数且不超过DECIMAL(12,2)上限；qty为0至2147483647的整数。
- 没有媒体关联；shipping/tax配置为非空字典列表。此检查只证明结构非空，不认证配置商业语义。
- 导入策略版本匹配，无硬阻断、review类别受支持且来源快照hash对应导入来源。

预检快照含配置摘要及商品数据，属于受权后台资料，不应当作公开商品API。

### 2. review

请求含 `product_id`、预检得到的 `snapshot_digest`、`evidence`。服务重新取当前锁定快照，不一致则409；不会重新获取一份快照来替代操作者原先审阅的内容。

`evidence`必须为以下**精确九个字段**，canonical JSON最多32768字节：

```json
{
  "scope": "catalog-only-no-checkout",
  "observed_at": "2026-11-17T00:00:00+08:00",
  "currency": {"code": "USD", "reference": "example-currency-record"},
  "inventory": {
    "mode": "single-location-no-backorders",
    "quantities": [{"variant_id": 456, "available": 5}],
    "reference": "example-stock-record"
  },
  "fulfillment": {"mode": "manual", "reference": "example-fulfillment-record"},
  "shipping": {"config_digest": "由预检快照返回的shipping_digest", "reference": "example-shipping-record"},
  "tax": {"config_digest": "由预检快照返回的tax_digest", "reference": "example-tax-record"},
  "content": {"reference": "example-content-record"},
  "resolutions": [
    {"category": "source_currency_unverifiable", "disposition": "verified-local-configuration", "reference": "example-currency-resolution"}
  ]
}
```

示例不是可直接发布的真实证明：时间、variant ID、全部数量、规则digest和每一项resolution都必须取实际核验依据。不能复制示例日期、测试引用或仅填默认值。

具体约束：
- `observed_at`必须有时区、不在未来，至多24小时前；审核时和首次发布时均重验。
- currency code必须与快照一致，不进行汇率推断或换算。
- inventory必须恰好覆盖全部规格，每个variant_id恰好一次，available逐项等于本地qty；bool/字符串不能冒充整数。
- shipping/tax摘要必须与当前快照完全一致；fulfillment只允许manual。
- resolutions必须恰好覆盖预检的全部required_categories，无重复/遗漏：external_images、source_publication、unsupported_fields、market/translation/collection/plugin语义为 `excluded-from-catalog`；其余为 `verified-local-configuration`。
- 所有reference是3–160字符可追溯编号，允许ASCII字母/数字/`.`/`_`/`:`/`/`/`-`，首字符字母数字；禁止 `://` URL。不得放密钥、客户资料或原始支付凭据。

成功创建不可改写的审核记录，返回UUID `review_id`、UTC过期时间、快照摘要、规则版本；审核从创建起15分钟内有效。审核重试目前会创建另一份审核记录，不是同一审核的幂等写入；它们仍绑定同一快照，首次成功发布会使其他审核失效。

### 3. publish

由**另一个有publish权限的账号**请求：

```json
{"product_id":123,"review_id":"实际审核UUID","confirm_publish":true}
```

只接受JSON布尔值true。服务验证权限、审核归属与有效期、快照/证据摘要、本地规则与证据一致性，原子改status=1并追加publish事件。

相同review仅在未过期、两人的实时权限仍有效、规则版本未变、当前完整快照仍与事件一致时返回 `replayed=true`，不重复写事件。过期后、下架后、商品/来源/配置/店铺代际变化后都拒绝历史确认；这是一种保守的短期重放，不是永久幂等键。

### 4. withdraw

具有withdraw权限的账号请求：

```json
{"product_id":123,"publish_event_id":"当前发布事件UUID","reason_reference":"incident-2026-001","confirm_withdraw":true}
```

必须引用该商品**最新发布事件**，不能用旧事件撤掉后续发布。成功原子设status=2，追加带reason、前后商品快照、epoch的withdraw事件；相同理由/事件且状态仍一致可重放。商品下架后旧审核不能重新发布，须新preview/review。

下架不依赖shipping/tax配置或描述依然有效，但要求授权、schema和可识别的有效发布审计链；管理员直接删除/损坏审计链不在自动恢复范围。

### 5. audit

请求 `{"product_id":123,"limit":50,"offset":0}`；limit为1–100，offset非负整数。返回events和reviews（含其JSON快照）、当前商品状态及两组独立next_offset。排序created_at+id稳定，但同一时间戳的UUID顺序不代表因果先后；应通过review_id和publication_event_id关联事件。该接口只读取，不验证每个历史事件是否仍适用于当前状态。

## 修改失效与并发边界

共享店铺行锁统一串行化本应用的目录写入。publication epoch是店铺级单调版本：普通商品save、成功新商品导入、图片关联写入、店铺/系统配置写入、publish/withdraw均递增。**同一店铺其他商品改动也可能使已有审核/重放失效**，这是第一版保守选择，不是按商品精细失效。

即使字段改回原值、数据库时间戳同秒，epoch也能捕获受支持写入。MySQL写路径在拿到店铺锁后采用 `FOR UPDATE`/刷新读取，避免鉴权提前建立REPEATABLE READ快照导致旧数据覆盖新数据。普通save提供的变体仍为追加语义（不是稳定ID的完整upsert），现已拒绝店内重复SKU；客户端不得依赖重复save无限追加相同SKU。

这些保护不拦截数据库管理员的直接SQL、任意插件或绕过服务的代码。直接SQL修改后又恢复全部字段/代际，不保证被发现。不能把ORM不可变事件listener说成DB触发器、密码学签名或恶意管理员防篡改系统。

## 显式迁移

新表：`product_publication_epoch`、`product_publication_review`、`product_publication_event`。审核和事件ORM update/delete会拒绝；publish事件review_id数据库唯一，withdraw事件review_id为空，历史记录不删除。

迁移工具不读应用默认配置；先配置专用显式环境变量，凭据不应进入命令行历史：

```powershell
# backend目录；只读审计，未授权现库写入时仅检查
.\.venv\Scripts\python.exe -m app.db.publication_migration --db-url-env MYFY_PUBLICATION_DB_URL
# 另行确认备份、恢复验证和停写以后，才准执行：
.\.venv\Scripts\python.exe -m app.db.publication_migration --db-url-env MYFY_PUBLICATION_DB_URL --apply --ack-maintenance --expect-database APPROVED_DATABASE
```

仅增建缺失表，检查signed BIGINT基础ID、FK/PK/唯一约束/列类型/可空性、MySQL LONGTEXT/InnoDB及非级联FK；不改变业务数据、不自动授权角色、不自动发布。MySQL DDL独立提交：中断可能留下部分表；重复前先审计，兼容才补缺失表，不DROP/重建。工具version是结构契约标签，不会修改已有财务迁移版本账本。所有旧服务写入者必须同时更新，迁移期间必须停止全部写入。

SQLite审计连接退出会恢复query_only；只读不存在文件不建库。退出码0为schema verified，2为需迁移/阻断，3为异常；驱动异常不输出DSN或秘密。结构验证不证明业务证据/整个数据库正确性。

## 验证及尚未完成

2026-11-17当前代码完整回归：SQLite **1274 passed, 13 skipped, 1 warning（54.34秒）**；新UUID MySQL **1287 passed, 1 warning（66.79秒）**。主测试库 `fecify_test_015ba5a126a94b91a7facc74a5d629b0` 与专用迁移UUID库保留，没有DROP现库；13个SQLite跳过项为MySQL能力测试。应用和本轮测试Ruff通过；全量Ruff只有既存 `tests/test_extended.py:26 F841`，警告为既有Starlette/httpx弃用。

隔离测试覆盖合成真实导入→预检→审核→不同账号发布→审计下架→重新审核，错误证据、scope/时间/数量/配置/权限/摘要/跨店/幂等/审计不可变；MySQL验证相同review并发只有1事件、不同review并发只1次成功、先前RR快照不能改写已发布商品、配置更新保留并发提交的新字段。迁移验证独立新库缺表创建、重复保留、模拟中断恢复、错误结构和只读CLI拒绝。真实MySQL进程崩溃/迁移锁竞争未验证。

**合成证明不是用户商品真实来源事实**；用户Shopify附件仍仅做导入回归，未为它编造证明或发布。没有新增发布浏览器流程测试（目前只有API），不把之前导入工作台浏览器通过当作发布UI验收。

未完成：发布管理页面、外部证据集成/真实性验证、公开目录渲染与媒体发布、购物车/库存预留/结账/税务/物流引擎、历史无策略回执自动升级、数据库级审计防篡改。没有访问现有业务库、下载真实图片、部署或推送。
