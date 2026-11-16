# MyFY · Medusa 平台

`server/` 是当前平台：Medusa 2.22.7（TypeScript API + 内置 `/app` 管理后台）。一个所有者管理多个店铺，不是多租户系统。根目录 `backend/` 仅保留为旧 Python 参考。

店铺 = Sales Channel + 独立 Publishable API key；区域负责币种和国家。API key 用于店铺商品范围，不是管理员凭证，也不是安全租户隔离。数据库为 PostgreSQL；本地使用默认内存事件总线、缓存和锁，不需要 Redis。Compose 提供 Redis 7，但当前服务没有连接它。生产前必须配置持久化工作流、Redis 事件总线/缓存/锁等对应模块，仅设置 REDIS_URL 不等于完成生产配置。

## Windows（PowerShell + Docker Desktop）

需要 Node.js >=22.22.0、npm、Docker Desktop（Linux containers）。

```powershell
cd medusa
$env:POSTGRES_PASSWORD = Read-Host "设置本地数据库密码"
docker compose up -d
cd server
npm ci
Copy-Item .env.template .env
# 编辑 .env：DATABASE_URL 密码与上述一致（URL 特殊字符需编码）
# JWT_SECRET、COOKIE_SECRET 分别填入随机值；可用下行生成，每个运行一次
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# ADMIN_EMAIL / ADMIN_PASSWORD 使用你自己的本地管理员账号，不要提交
npm run db:migrate
npm run seed
npm run dev
```

访问 http://localhost:9000/app，用 `.env` 中的管理员账号登录。seed 在标准输出打印两店 publishable key，调用 `/store/products` 时放入 `x-publishable-api-key` 请求头。不要把运行输出或 `.env` 提交。结束时 Ctrl+C，再到 `medusa/` 执行 `docker compose stop`；数据保存在 Docker named volume。

## Linux（不使用 Docker）

需要 PostgreSQL 服务端（必须有 initdb/pg_ctl，不仅是客户端）。下面仅用于隔离的本地临时测试：回环地址、trust 认证，不能用于生产或共享机器。不要复用已有数据目录；先确认 55432 空闲。

```bash
export PATH=/usr/lib/postgresql/17/bin:$PATH
initdb -D /workspace/myfy/pgdata -U myfy --auth-local=trust --auth-host=trust
pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
createdb -h 127.0.0.1 -p 55432 -U myfy myfy
cd /workspace/myfy/repo/medusa/server
npm ci
cp .env.template .env
chmod 600 .env
# DATABASE_URL=postgres://myfy@127.0.0.1:55432/myfy
# 同 Windows 步骤填写随机 JWT_SECRET / COOKIE_SECRET 及管理员账号
npm run db:migrate
npm run seed
npm run dev
# Ctrl+C 后：
pg_ctl -D /workspace/myfy/pgdata stop -m fast
```

本次 Linux 实测 Node 24.22.1、npm 11.21.1、PostgreSQL 17.12；Windows/Docker 路径未实测。依赖直接版本固定，传递依赖由 package-lock.json 固定；日常使用 `npm ci`。`npm run typecheck` 检查类型，`npm run build` 生成 `.medusa/` 生产构建（生产运行仍需部署配置）。

## TEST 种子约定

- `TEST Shop A` / `TEST Shop B` 各一个 key；A 有专属商品和共享商品，B 只有共享商品。
- `TEST US`：USD/us；`TEST EU`：EUR/de,fr。仅 `pp_system_default` 手动支付，自动税额关闭。
- 一个 `TEST Warehouse` 关联两渠道；一个配送集合、两个国家服务区域，各一个 TEST flat rate 运费选项，分别 5 USD / 5 EUR。Medusa v2 金额用主币单位，5 表示 5.00，不是 5 分。
- 每件商品两个 TEST 变体，各有 USD/EUR 价格和初始库存 100。
- 每次运行必须提供 ADMIN_EMAIL/ADMIN_PASSWORD。按 TEST 名称/handle/SKU 查找后补建，不重复创建；既有库存与管理员密码不重置。不要并发执行，修改已存在的 TEST 数据不会被完整重建。管理员邮箱改变会创建新账号。
- Medusa 迁移另行自动生成默认渠道和默认 key，种子不删除它们；TEST 两把 key 各只链接自己的渠道。

## 商品 CSV 导入

在 `server/` 执行（数据库须启动，HTTP 服务不必启动）：

```bash
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel "TEST Shop A" --currency usd
# 检查报告后显式提交；所有商品只写草稿
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel "TEST Shop A" --currency usd --commit
npm run import:products -- --file src/import/__fixtures__/synthetic-fecify-valid.csv --format fecify-v1 --sales-channel "TEST Shop A" --commit
npm run test:unit
```

默认 **dry-run**，读取数据库计算计划，不写商品。必须显式 `--format shopify|fecify-v1`，不自动检测。提交必须指定唯一 `--sales-channel "名称"` 或 `--sales-channel-id ID`。`--currency usd` 必须属于既有区域；不指定则不创建价格行，原价存 metadata 并标记 `currency_unconfirmed`。已有价格在无币种更新时保持不动，不表示已确认其币种。

报告默认写入已忽略的 `server/.import-reports/`；可用 `--report 路径` 指定**新文件**，拒绝覆盖。报告包含完整诊断代码和计划，不包含原始字段/URL/凭证。`--attach-image-urls` 可附加远程 URL 字符串，默认关闭；导入进程始终不下载图片、不查询 DNS。后续浏览器显示远程图可能访问对应站点。

导入从不发布、配置税/履约或创建库存数量；保持 Medusa 默认库存管理，原数量、原业务字段、未知列与来源行保存在 metadata。所有导入商品均需复核。已发布商品、缺 SKU、冲突或格式错误会整批阻断并非零退出；运行时逐商品 workflow 失败可能保留前面已成功的商品，**不是整文件事务**。相同输入与设置重复提交不新增商品/变体。

当前保守限制：不支持 `--stock-location`、`--parse-only`、选项名称/新选项值迁移、删除变体、覆盖非本导入器价格或其他币种/规则价格；不支持并发导入或导入同时人工编辑。无选项单变体使用 Medusa 必需的 `Title / Default Title` 结构占位，metadata 标记它不是来源规格。CLI 上限 4 MiB、10,000 行、1,000 商品、每商品 100 变体。字段映射及行为见 [导入说明](docs/import.md)，实测见 [Task 02 验证](docs/verification/task-02.md)。

## 店面（storefront）

`storefront/` 采用官方 Medusa DTC starter（来源 commit 见其 README），Next.js **16.3.8** / React **19.0.5** / Playwright **1.65.1**。直接依赖精确固定，使用 `npm ci`。Node 推荐本次验证的 24.22.1（不要使用 Node 25+）。

先按前文启动 PostgreSQL、迁移和 seed，再启动 `server/` 的 `npm run dev`。已有 TEST 数据不必重新 seed。Windows 使用 Docker Desktop 启动前文的 Postgres；Linux 复用既有集群，不重复 initdb。随后另开终端：

```powershell
# Windows PowerShell
cd medusa/storefront
npm ci
Copy-Item .env.template .env.local
# 编辑 .env.local：填 Shop A publishable key，默认 us、backend localhost:9000
npm run dev
# Shop B 在第二终端运行（同一目录）：
$env:PORT = '8001'
$env:NEXT_PUBLIC_BASE_URL = 'http://localhost:8001'
$env:NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY = Read-Host 'Shop B publishable key'
npm run dev
```

```bash
# Linux，在 medusa/storefront 下
npm ci
cp .env.template .env.local
chmod 600 .env.local
# 编辑 .env.local 填 Shop A key
npm run dev
# 第二终端，同目录；read 避免 key 写入命令历史
read -rs -p 'Shop B publishable key: ' NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
PORT=8001 NEXT_PUBLIC_BASE_URL=http://localhost:8001 npm run dev
```

店铺 = Sales Channel + 对应 publishable key。不要把管理员凭证用于店面。必填 `NEXT_PUBLIC_MEDUSA_BACKEND_URL`、`NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`；`NEXT_PUBLIC_DEFAULT_REGION=us`、`NEXT_PUBLIC_BASE_URL` 见模板。`server/.env` 的 STORE_CORS / AUTH_CORS 必须允许 8000、8001（模板已更新）。不同 key 使用独立进程和 Next 缓存目录；购物车 cookie 按 key 的摘要命名，避免同域不同端口串购物车。换 key 应重启进程；生产需各店独立构建/主机，不能把同一预构建公开环境变量用于两个店。

| Shopify 路径 | 本店 TEST US 路径 |
| --- | --- |
| 首页、商品列表 | `/` 或 `/us`（本次最多 100 件；TEST 数据无集合） |
| `/products/:handle` | `/us/products/:handle` |
| `/collections/:handle` | starter 保留 `/us/collections/:handle`，未构建 TEST 集合 |
| `/cart` | `/us/cart` |
| `/checkout` | `/us/checkout` |
| 下单成功 | `/us/order/:id/confirmed` |

国家来自已有 TEST US / EU 区域（us/de/fr），没有新增 locale。验收只用 US/USD。结账为 guest，配送 `TEST US flat rate` 为 $5.00，支付只列 `TEST / Manual Payment` (`pp_system_default`)；随后在现有 `/app` 管理后台点击 Capture payment → Confirm。税额由后端返回，不启用税服务。seed 无图片，使用 starter 内置占位图标。

### 浏览器验收

按 **Postgres → Medusa → Shop A → Shop B → Playwright** 顺序启动，避免并行重型构建。安装系统 Chrome 后，在已运行的双店栈上：

```bash
cd medusa/storefront
npm run typecheck
npm run e2e
```

测试使用系统 Chrome（`channel: "chrome"`）、1 worker、独立浏览器上下文；额外验证同一上下文的双端口购物车隔离。后台账号从 `server/.env` 读取，不记录 trace/video/登录截图。测试会创建并捕获一个合成订单，消耗一个库存，不清库；应只对本地 TEST 栈运行。默认端口 8000/8001/9000，可用 SHOP_A_URL / SHOP_B_URL / ADMIN_URL 覆盖。截图写 `docs/verification/task-03/`。系统 Chrome 不可用时需自行安装 Playwright Chromium 并调整 channel（本次未需要）。完成后各服务终端 Ctrl+C，Linux `pg_ctl ... stop -m fast`，Windows `docker compose stop`。

## 优惠码

数据库启动后，在 `server/` 运行 `npm run seed:promotions`；按 code 查重，只补建，不覆盖既有设置。使用 Medusa 2.22.7 内置 Promotion/core-flows，无自定义折扣引擎。

| TEST 代码 | USD 商品折扣（不减运费） |
| --- | --- |
| TEST10 | 商品金额 10%，$25 → 减 $2.50 |
| TEST5OFF50 | 原生 `item_subtotal >= 50`，跨商品分摊固定 $5；$25 无效，2 × $25 → $45 |
| TESTSHOPA | 10%，原生 `sales_channel_id` 限 TEST Shop A；Shop B 无效 |

购物车和结账页点击 **Add Promotion Code(s)**。未知代码/不满足条件均显示提示；原生 API 对未知码返回 400，对不适用的有效码返回 200、无折扣。测试以单码、US/USD、无税为准，叠加、并发、EU 未验收。集成验证：`node tools/verify-promotions.mjs`（本机 55432 隔离库 + 9000 API）。

## 订单查询

后台 `/app/orders`：Search 输入订单号（不带 #）或客户邮箱；**Add filter → Sales Channel → TEST Shop A/B** 筛选。注册客户在表格中可能显示姓名，邮箱仍可搜索。原生 q 跨字段模糊匹配，数字也可能命中邮箱，请核对订单号列。订单详情展开 **Discount Total** 查看优惠码及折扣。

客户登录 `/us/account` 后在 `/us/account/orders` 查看自己的列表和详情。服务端已修补 Medusa 默认“知道 order ID 即可读取”的行为：注册客户订单只允许所属客户读取；其他客户/匿名即使知道 ID 和邮箱也返回统一 404。订单数据不使用 Next 持久缓存。

Guest **订单号 + 邮箱公开查询未实现**：顺序订单号易枚举，邮箱不能证明持有人身份；本地内存限流不能作为生产多实例防护。暂保留 checkout 成功页：服务端要求不透明 order ID + 精确邮箱，店面在结账后设置 1 小时 HttpOnly receipt cookie；无 cookie、错误邮箱/ID 返回 404。这不是长期查询/邮件验证机制，生产仍需网关限流与真正的邮件验证或签名凭证。注册客户不能通过 guest 路径绕过归属检查。

验收见 [Task 04](docs/verification/task-04.md)，`storefront/npm run e2e` 同时运行 Task 03/04。客户密码在测试运行时随机生成；测试保留合成客户/订单，不清库。

## 未完成

真实支付/Stripe、税务服务、邮件、生产部署、真实 CSV、主题定制、移动端和并发下单尚未完成或验证；账户订单与后台订单搜索已按 Task 04 验收；其余店面搜索、政策页面及集合功能不属于本次验收，政策示例不能直接用于真实商店。CSV 导入管理界面/生产加固和多租户未实现。本机真实浏览器结果见 [Task 03](docs/verification/task-03.md)，之前 API/导入结果见 Task 01/02。
