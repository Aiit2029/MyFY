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

## 退款与编号（2026-11-14）

- 新订单/退款编号为 `V2-ORDER-` / `V2-REFUND-` + 20 位全局序列，不再采用条数+1，也不再采用店铺自定义前缀。序列表 `document_sequence` 通过 MySQL 原子 UPSERT 递增，随后在同一事务/连接读取；提交前持有行锁，失败事务回滚编号。不得重置序列；外部系统只应使用提交成功返回的编号。
- 已有库须由管理员另行审阅并执行 `migrations/20261114_document_sequence.sql`，应用本身不自动迁移。先停止旧版本写入；旧版曾将 processing 退款立即计入累计，必须人工核对历史财务数据，不能直接将历史处理中的记录套用新逻辑。此次未迁移或修正任何现有库数据。
- `POST /order/refund/create?shop_id=...`：`{order_id, amount, reason?}` 创建 `status=1` processing，**不增加 refunded_amount**。可用额度 = 实付 `paid_amount` − 成功累计 − processing 金额；failed 释放额度。
- `POST /order/refund/update-status?shop_id=...`：后台鉴权接口，`{refund_number, amount, status, gateway_refund_id?}`。仅支持 processing→2(success)/3(failed)。相同终态、金额、渠道编号重复成功；任何冲突返回409，不能反转终态。只有 success 在同一事务增加累计并更新订单支付状态。成功累计等于实付即全额退款（可能小于订单总价）。
- 所有订单后台接口检查 token 的 shop_ids，查询同时限定 shop_id。登录从角色 `permissions` JSON 的 `shop_ids` 整数数组签发店铺授权；缺少/格式错误默认无权，不把空数组当全店权限。现有角色需要管理员显式授予并重新登录（此次不改现有数据）。权限更改需撤销旧 token；其他模块仍需独立权限审计。
- `POST /payment/refund/callback`：与后台完成接口相同字段，另需 `shop_id`。`POST /payment/callback`：`{order_number, paid: true/false, amount?}`。两者均要求 `x-payment-signature = HMAC-SHA256(原始请求体, PAYMENT_WEBHOOK_SECRET)` 的十六进制值；使用 await request.body()。未配置/默认占位密钥返回503，签名错误返回401，**不再跳过验签**。支付重复依据数据库状态/金额幂等，无内存去重。
- **这只是签名回调协议占位，不是真实支付/退款渠道**：未调用渠道退款、未提供渠道证书验证、事件时间窗/防重放事件表、自动重试或对账。后台完成入口仅适合受信任操作员模拟渠道结果，不代表资金实际退回。
- 金额用 Decimal 校验，拒绝非有限数、负数、零退款、超过两位有效小数及 Numeric(12,2) 溢出。退款与支付写入锁定订单行；退款完成再锁退款行，额度查询使用锁定读取避免 MySQL REPEATABLE READ 旧快照。直接修改订单状态不能绕过退款记账。
- 生产并发保证针对 MySQL/InnoDB；SQLite 仅用于快速逻辑测试，不支持 FOR UPDATE，不能作为并发财务部署后端。

## 安全测试

`tests/conftest.py` 在导入应用之前覆盖 DATABASE_URL：默认每次使用唯一临时 SQLite 文件和临时上传目录，检查目标后建表/seed，结束只清理自己创建的临时目录，不访问原 fecify。旧测试原先直接共享 .env 库，现已隔离。不要绕过 conftest 单独执行测试文件。

```powershell
.venv/Scripts/python.exe -m pytest -q
# MySQL真实行锁测试：仅 CREATE 唯一 fecify_test_<uuid>，绝不 DROP；测试库保留供人工检查。
$env:FECIFY_TEST_MYSQL='1'
.venv/Scripts/python.exe -m pytest -q -s
Remove-Item Env:FECIFY_TEST_MYSQL
.venv/Scripts/python.exe -m ruff check app tests
```

MySQL模式从 DB_* 读取连接凭据，不选择现有库；CREATE DATABASE 失败即停止，不回退到 fecify。使用仅限测试实例的账号；测试覆盖签名、额度占用/释放、终态重复冲突、跨店/未登录、40并发序列分配、MySQL同订单并发退款与重复成功。SQLite会明确skip真实行锁测试。

### 主审补充保护

- 含非 `V2-REFUND-` 旧编号退款的订单，退款创建与终结均返回409，保留原金额与状态，不自动猜测旧账结果。此保护按编号区分本项目两代记录；管理员不得通过改编号绕过。现已提供本地显式对账工具（见下节）；只有完整的核对结果与匹配审计凭证才能解冻，存量数据不会自动修正。
- 通用支付状态接口不能直接标记已付款，也不能直接标记退款；收款必须经过验签支付流程。
- 序列表迁移的前提是现有库已具备 `8b32059` 的 ORM 订单/退款结构；根目录旧 `ddl.sql` 缺少后续财务字段与退款表，不能宣称与当前ORM完全对齐。该旧DDL库需另做完整迁移，本次没有执行现库迁移。

### 本次验证记录

- 主审补丁后 SQLite 全套：`43 passed, 1 skipped, 1 warning in 12.76s`；skip 是 MySQL 行锁测试。
- 主审补丁后 MySQL 全套：`44 passed, 1 warning in 13.63s`；保留隔离测试库 `fecify_test_37890d1b424242e7bae302eda43353cc`。子agent此前测试库 `fecify_test_51217fc6796945be9ba0ff09e3e3ef5f` 及首次UUID库亦保留，未执行任何 DROP。
- `ruff check app tests/conftest.py tests/test_order.py tests/test_refund_safety.py tests/test_legacy_refund_guard.py`：All checks passed。
- `ruff check app tests`：仍有既存 `tests/test_extended.py:26` F841（unused cid）1项，未扩大范围修改。
- warning 为 Starlette TestClient 对 httpx 的弃用提示；未改依赖。未启动服务、未提交/推送、未对现有 fecify 执行迁移或数据操作。

## 只读检查、版本迁移与旧退款对账（2026-11-15）

操作说明见 [MIGRATIONS.md](MIGRATIONS.md)。默认不读取应用 `.env` 选择业务目标，需要显式连接目标；检查器只读，结构迁移和对账提交分别需要明确开关及确认。未在现有业务库执行过任何迁移或修账。

- 结构工具只接受已具备 `8b32059` 财务结构的库，检查字段类型/精度/约束/InnoDB，并增量建立序列、对账凭证及版本记录。原始 `ddl.sql` 起点被明确拒绝，不能由订单总价推断实付金额。
- MySQL DDL 不具备整批事务回滚：异常后先只读核对，再显式确认续跑；不会删除重建表或重置序列，版本记录只能在验证成功后写入。
- 对账工具仅本地操作，无公开 HTTP 接口。先导出精确快照，再独立核验每一笔旧退款结果并提供操作员、外部证据编号和完整计划；默认仅校验后回滚。提交只支持显式指定的 MySQL 目标。
- 旧 `processing` 并不代表真实成功；必须在计划中逐笔明确成功/失败，不允许遗漏、改金额或更改编号。对账保留实付，从核实退款结果重新计算累计；同时保存计划摘要及前后快照。同计划重试不重复修账，冲突计划或数据漂移拒绝。
- 凭证不可变性由应用 ORM 保护，并非数据库管理员防篡改系统；数据库写权限和外部证据真实性仍需人工治理。无凭证/凭证漂移继续冻结，正常后续 V2 退款仍可进行。

### 迁移/对账增量最终验证

- SQLite 全套：`89 passed, 4 skipped, 1 warning in 18.40s`；MySQL 全套：`93 passed, 1 warning in 20.98s`（2026-11-15）。
- 覆盖只读检查、受支持结构迁移/重复执行/中断续跑模拟、明确旧 processing 结果、冲突/同计划并发、损坏凭证拒绝、CLI真实提交、解冻后正常退款接口。
- 最终MySQL测试主库：`fecify_test_8924201a90ec4b43807675c79e1acc2f`；另建迁移/CLI UUID测试库均保留，无DROP；未连接现有业务库。
- 应用及全部本次相关测试 Ruff 通过；全量 Ruff 仍仅既存 `tests/test_extended.py:26` F841。warning 仍是 Starlette/httpx 弃用。
- 真实MySQL故障崩溃恢复与多个迁移进程抢锁未验证；早期DDL完整升级、实际业务对账/上线未执行。

## 商品批量导入与店铺权限（2026-11-15）

- 已实现CSV预检/确认创建接口、Shopify传统英文格式及测试站fecify-v1显式适配，详见 [SHOPIFY_IMPORT.md](SHOPIFY_IMPORT.md) 和 [CATALOG_IMPORT.md](CATALOG_IMPORT.md)。后续已补充 `/admin/import` 同源工作台（见下节），但未部署/启动业务服务器，不代表线上站点已更新。
- 只创建草稿，支持多规格/SKU/价格/汇总库存/安全描述；需声明来源币种与目标一致。整批失败回滚，同来源原文件重复不新增；来源handle和SKU冲突拒绝，不覆盖已有商品。图片仅来源URL元数据，无下载/媒体关联。
- 现库须另审阅独立导入表迁移：`python -m app.db.product_import_migration --db-url-env MYFY_IMPORT_DB_URL`（只读检查）；提交额外需`--apply --ack-maintenance --expect-database <database>`。只增建2表并校验字段/FK/复合PK/LONGTEXT/InnoDB，不修改财务迁移版本、不迁移旧unsigned结构。API不自动建表。
- 全后台现有shop入口统一严格授权；空/畸形scope拒绝。商品/菜单/评论等子对象限定shop，混合批删除预验证；图片上传分组白名单、固定MIME后缀、限长读取、独占文件创建。账号停用/删除和token-owner不匹配立即拒绝；7项全局目录仍仅鉴权。不是完整生产安全认证，图片内容嗅探/基础设施上传限额/实时角色撤销仍待补。
- 用户Shopify样本：11商品/240变体/441数据行，0解析错误/1447警告；隔离SQLite和MySQL已创建草稿并验证重试。USD仅测试假设，真实导入币种仍待确认。测试站样本707商品分4批，但重复SKU、超长SKU、负库存、handle限制仍阻断，不自动修正。
- 最终全套SQLite：`761 passed, 6 skipped, 1 warning in 32.37s`；MySQL（含真实Shopify文件opt-in）：`767 passed, 1 warning in 37.51s`。主库`fecify_test_192bbe087c3940fdabfd8f1ecf2816dc`保留未DROP；其他专用UUID测试库亦保留。现有业务库、原始CSV均未修改。
- 全量Ruff仅既存test_extended.py:26 F841；其余代码与测试通过。仍一条既存Starlette/httpx弃用警告。

## 导入工作台与受控图片迁移（2026-11-15 晚间）

详见 [IMPORT_WORKBENCH.md](IMPORT_WORKBENCH.md)。

- 已挂载同源 `/admin/import`：登录/内存凭证、CSV上传预检、商品与诊断分页、完整JSON/防公式CSV诊断下载、字段变化使确认失效、接受警告与二次确认后创建草稿。页面不会自动提交、上架或加载外站图片。
- 图片迁移是独立的preview/commit：默认关闭，启用后仍需精确域名白名单、店铺权限和逐批确认。每批最多8个唯一URL，DNS全结果过滤与数值IP绑定、TLS验证、无代理/跳转、下载大小/期限限制，JPEG/PNG/WebP验证后重新编码；不会直接信任CSV中的URL。
- 下载前后校验商品/规格/来源/图片关联；下载阶段不持有DB锁。成功事务建立媒体与商品/变体关联，记录回执以防重复；人工图片、数据/文件漂移拒绝覆盖。文件/DB不保证跨系统原子提交，COMMIT异常及崩溃后的遗留文件需人工对账。
- 独立增建图片迁移记录表工具：`python -m app.db.image_migration_schema --db-url-env MYFY_IMAGE_DB_URL`；写入还需`--apply --ack-maintenance --expect-database <database>`。本轮没有对现有业务库执行。
- 最终全套SQLite（含实际Shopify文件只读验证）：`1032 passed, 8 skipped, 1 warning in 39.29s`；MySQL：`1040 passed, 1 warning in 43.14s`，主隔离库 `fecify_test_ac327a67e7304f1e9c6f5a5d3e90a9dc` 保留未DROP。
- 真实Chrome验证实际静态页面+拦截模拟API，覆盖确认/竞态/错误/XSS/凭证/五种宽度；后端另经隔离集成测试。所有图片网络测试为模拟，没有下载用户CSV远程图片。未启动/部署业务服务器；不是线上迁移成功声明。
- 本轮应用/测试Ruff通过，完整Ruff仍只有既存 `tests/test_extended.py:26 F841`；diff检查通过，仍有CRLF提醒及Starlette/httpx弃用警告。新增Pillow12.3.0只安装于项目虚拟环境并记录锁文件。

## 版本化导入策略与来源保全（2026-11-16）

规则及样本决策见 [IMPORT_POLICY.md](IMPORT_POLICY.md)。默认由系统判断，不把每条警告的处理方式交给操作者：规范字段自动接收，业务依据不明的字段只保全到隔离草稿，错误/身份冲突硬阻断。

- policy与原单元格快照绑定确认摘要，预检/提交/回执均有固定策略版本；原始未映射列作为惰性来源数据留存，不当HTML渲染或执行。
- CSV币种仍无法证明；声明币种只核对目标设置，不自动换汇。库存保留汇总数值而非已核验可售库存，税/配送/履约等未实现语义不启用。
- 后端通用save禁止导入来源商品设status=1（409），包括旧来源或伪造policy；接受警告不能解除发布隔离。当时未实现的发布就绪流程已在后续增量加入独立目录核验API（见下节），仍不表示商品已可结账销售。
- 旧回执缺策略、损坏或策略/摘要不同，预检can_commit=false并给出replay_blocked_reason；提交拒绝，不自动重导或伪造历史验收。相同新策略的原文件重试保持幂等。
- 当前SQLite全套含真实附件：`1157 passed, 8 skipped, 1 warning in 41.45s`；新UUID MySQL：`1165 passed, 1 warning in 42.99s`，主库`fecify_test_647c4e517a3e4938a8ad3b8cab7e1c4e`保留未DROP。
- 实际附件断言已核对全部441条原始数据行/表头、逐变体SKU/价格/qty、策略落库及上架拒绝。真实Chrome→临时FastAPI→新SQLite亦通过：11草稿/240变体/11份策略来源记录，重试不增长；原件hash未变，图片关闭、媒体0，测试服务已停止。
- 模拟API浏览器回归另覆盖缺policy/策略硬阻断/旧回执禁用确认。应用和相关测试Ruff通过；全量仍仅历史`tests/test_extended.py:26 F841`，Starlette/httpx警告保留。
- 未访问或修改现有业务库、未下载真实图片、未部署、未commit/push。旧章节数字仅历史记录，本节对应当前代码验证。

## 受控目录发布与审计（2026-11-17）

规则、权限、证据结构、接口和迁移说明见 [PUBLICATION.md](PUBLICATION.md)。这是目录状态管理，不是可结账/付款/税务/物流的真实业务认证；本轮没有发布用户导入商品。

- 新增preview/review/publish/withdraw/audit五个POST接口。审核绑定商品、全部规格、来源manifest、配置摘要、店铺代际与规则版本；证明必须完整，scope固定catalog-only-no-checkout，观察时间不超过24小时，审核有效15分钟。
- 审核人与发布人必须不同；每步实时检查账号启用状态及publication动作的shop授权，发布时重新检查原审核人。没有默认管理员豁免，不给现有账号自动授权。
- 已发布导入商品禁止普通save原地修改或直接下架；店内有已发布导入商品时阻止店铺/系统规则修改。先审计withdraw，再编辑，再创建新审核。图片迁移也不能改已发布商品。
- 受支持的商品/导入/图片/配置写入递增店铺epoch，修改后恢复原值仍使旧审核失效；行锁与当前读取防止MySQL旧快照绕过。普通save新增规格时禁止店内重复SKU；既有追加语义未改为完整upsert。
- 显式增建epoch/review/event三表的工具默认只读，apply要求准确目标和停写确认；审核/事件ORM修改删除拒绝，发布review_id数据库唯一。没有现库迁移或角色授权操作。
- 最终完整SQLite含原Shopify附件导入回归：`1274 passed, 13 skipped, 1 warning in 54.34s`；全新隔离MySQL：`1287 passed, 1 warning in 66.79s`。主库`fecify_test_015ba5a126a94b91a7facc74a5d629b0`及专用UUID迁移库保留，无DROP现库。
- MySQL覆盖同审核并发只1事件、不同审核只1次发布、旧读不能改已发布商品、配置写入保留并发更新。迁移含缺表创建/重复保留/模拟中断恢复；真实MySQL进程崩溃和迁移锁竞争未验证。没有发布UI/浏览器验收，不沿用旧导入页面测试作发布证明。
- 应用及发布相关测试Ruff通过，完整Ruff仅既存`tests/test_extended.py:26 F841`；diff检查通过（CRLF提醒），pytest仍一条Starlette/httpx弃用警告。未commit/push/deploy，未下载真实图片。

## 注意

- 数据库连接读 `backend/.env`（`DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`），本机 root 密码已写入该文件，仅限本地开发。
- `security.py` 的 `jwt_secret` 与 `init_db.py` 的 seed 测试密码均需在生产替换。
- 鉴权走 `access-token` 头（兼容 `Authorization: Bearer`），响应信封 `{"code":200,"data":...,"message":"success"}`。
