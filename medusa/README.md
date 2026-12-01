# MyFY · Medusa 平台

`server/` 是当前平台：Medusa 2.23.1（TypeScript API + 内置 `/app` 管理后台）。一个所有者管理多个店铺，不是多租户系统。根目录 `backend/` 仅保留为旧 Python 参考。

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
npm run import:products -- --file src/import/__fixtures__/synthetic-catalog-valid.csv --format catalog-v1 --sales-channel "TEST Shop A" --commit
npm run test:unit
```

默认 **dry-run**，读取数据库计算计划，不写商品。必须显式 `--format shopify|catalog-v1`，不自动检测。提交必须指定唯一 `--sales-channel "名称"` 或 `--sales-channel-id ID`。`--currency usd` 必须属于既有区域；不指定则不创建价格行，原价存 metadata 并标记 `currency_unconfirmed`。已有价格在无币种更新时保持不动，不表示已确认其币种。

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
| 首页、商品列表 | `/` 或 `/us`（首页最多 100 件） |
| `/products/:handle` | 直接服务；`/us/products/:handle` 保留 |
| `/collections/:handle` | 直接服务；`/us/collections/:handle` 保留 |
| `/cart` | `/us/cart` |
| `/checkout` | `/us/checkout` |
| 下单成功 | `/us/order/:id/confirmed` |

国家来自已有 TEST US / EU 区域（us/de/fr），没有新增 locale。验收只用 US/USD。结账为 guest，配送 `TEST US flat rate` 为 $5.00，支付只列 `TEST / Manual Payment` (`pp_system_default`)；随后在现有 `/app` 管理后台点击 Capture payment → Confirm。税额由后端返回，不启用税服务。seed 无图片，使用 starter 内置占位图标。Task 05 的可选 `seed-seo.ts` 为现有 TEST 商品补建集合。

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

真实支付/Stripe、税务服务、邮件、生产部署、真实 CSV、主题定制、移动端和并发下单尚未完成或验证；账户订单与后台订单搜索已按 Task 04 验收；其余店面搜索、政策页面及集合筛选/排序不属于本次验收，政策示例不能直接用于真实商店。CSV 导入管理界面/生产加固和多租户未实现。本机真实浏览器结果见 [Task 03](docs/verification/task-03.md)，之前 API/导入结果见 Task 01/02。

## SEO

每个店面进程/构建须配置自己的 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`、`NEXT_PUBLIC_BASE_URL`（完整 origin，无路径，例如 `http://localhost:8000`）和 `NEXT_PUBLIC_DEFAULT_REGION=us`。`/sitemap.xml` 使用该 key 的 Store API，分页读取全部已发布商品（每页100，无总数截断；提前空页报错），有 status 字段时再过滤 published。Medusa 集合是全局对象，因此仅收录**至少包含一件本店已发布商品**的集合；空集合不收录，其他店独占集合页返回404。

canonical 统一为 `/products/{handle}`、`/collections/{handle}`，无国家前缀；middleware 内部 rewrite 到默认地区，浏览器地址不变。原 `/us/...` 购物路径继续可用，但商品/集合 canonical、OG URL 与 sitemap 均使用无前缀地址；JSON-LD 价格统一按默认地区查询。`/collections/{c}/products/{handle}`（含地区前缀形式）301 到 `/products/{handle}`，不把 c 当成商品归属校验。未知路径实际返回404。sitemap、robots、`.well-known` 不加地区前缀。

重定向表在 `storefront/src/lib/seo/redirects.json`：以完整 base URL 为店铺键，值为旧路径→本店新路径的映射；编辑并重新构建/重启即可，无后台 UI。仅精确匹配，目标只能为站内绝对路径；返回301。本机 `http://localhost:8000` 含 TEST old-handle 示例，8001 不匹配。配置时不要建立循环。

商品 `metadata.seo_title` / `seo_description` 优先；否则标题用商品名，描述用约160字符纯文本，缺省用店铺说明。导入器的 Shopify SEO / Catalog v1 Meta 列自动映射到这两个字段，详见[导入说明](docs/import.md)。OG 使用标准 website 类型，Twitter 使用 summary（有商品图片则 summary_large_image）；无商品图片不输出 OG/Twitter 图片，已移除 starter 全局示例分享图。JSON-LD Product 的 Offer 使用实际 `calculated_price.calculated_amount` + `currency_code`（主币单位，25→25.00），无价格则省略 offers；不输出 availability、品牌、退货或配送政策推断。通过 JSON.stringify 和 `<` 转义防止 script 闭合注入。

`robots.txt` 允许目录、阻止 cart/checkout/account/order（含地区路径）并声明绝对 sitemap URL；这些私有页面及子页同时设置 `noindex, nofollow`。robots 禁止抓取后搜索引擎可能无法读取 noindex；这不是访问控制，也不保证立即去索引。实际访问控制仍按 Task 04。

本地验收（先启动隔离库与 API，集合 fixture 可在店面启动前执行）：

```bash
cd medusa/server
npx medusa exec ./src/scripts/seed-seo.ts  # 只允许本机55432/myfy；合成集合，重复运行不覆盖已有分配
npm run test:unit
cd ../storefront
npm run test:unit
npm run typecheck
node tools/verify-seo.mjs
npm run e2e
```

见 [Task 05 验证](docs/verification/task-05.md)。没有调用搜索引擎、Search Console 或 Rich Results；未实现 hreflang/多语言 SEO、大型 sitemap index 拆分、自动重定向历史、真实图片优化。现有集合商品展示/排序仍有 starter 的100件限制，**sitemap 不受此限制**；超50,000 URL 的站点需先实现 sitemap index。生产域名/HTTPS、生产构建运行、索引效果及 Core Web Vitals 尚未验证。

## 销售分析

后台侧栏 **Analytics**（`/app/analytics`），API 为管理员认证的 `GET /admin/myfy/analytics`。可筛选起止日期、Sales Channel、币种、IANA 时区；默认店铺时区 `Asia/Shanghai`，可用服务端 `MYFY_ANALYTICS_TZ` 或查询参数 `tz` 覆盖。默认最近30个本地日（含今天），最多366日，日界按时区/DST换算；不是按服务器 UTC 日期截断。未选币种时逐币种分区，绝不跨币相加或自动换汇。

主指标统计创建时间在区间内、未删除、非 canceled/draft 且 `is_draft_order=false` 的**全部订单，包括未付款**。Captured 分组含 captured、partially_captured、partially_refunded、refunded；授权未捕获含 authorized、partially_authorized；另列所有实际 payment status。部分捕获组的金额是订单金额，不代表实际捕获现金。

商品毛额为折前、不含税/运费的 `item_subtotal`；优惠为订单 `discount_total`；`shipping_total` 已扣配送优惠、含配送税；净额为计算后的订单 `total`；AOV=净额/订单数，件数为当前订单商品数量。税额展示实际值，本地 TEST 预期为0。**退款/退货不扣除**，不是现金流或财务收入确认报表，也不把退款订单从历史下单数删除。每日趋势补零；商品/变体按件数和折前收入分别排序，默认前10，API `top` 为1–50。

页面可导出汇总/Top CSV（`format=csv&section=summary|top`）；Top CSV 为按收入排名的变体，最多每币种 top 行；无邮箱/地址，文本转义并防表格公式注入。API 返回 `definition` 说明口径。使用 Medusa `query.graph` 每批500条读取计算总额及 `raw_*` 精确值，20位十进制定点累加，不读不存在的 order.total 数据列；未新增依赖，复用锁文件已有 `@medusajs/ui`。当前遍历全部匹配订单后汇总，不缓存，无并发快照保证；大规模性能未验证。

验证：`server/npm run test:unit`；隔离栈启动后 `node tools/verify-analytics.mjs` 只读对账。显式 `--seed` 每次额外创建3个 TEST Shop B 订单（USD、EUR、取消USD），仅允许本机55432/myfy；不清库。完整浏览器命令仍为 storefront 的 `npm run e2e`，随后恢复 Task 03/04/05 历史截图。细节见 [Task 06](docs/verification/task-06.md)。

### 店铺主题 / 新增店铺

每个域名运行独立 storefront 实例，主题通过公开的 `NEXT_PUBLIC_SHOP_THEME` 在构建时选择。主题文件仅放公开品牌配置，不放 key 或凭证。以下步骤适用于新增 TEST 店铺；真实上线另行验收。

1. 在 Admin（或受控 seed）创建 Sales Channel，创建 Publishable API Key 并只关联该渠道。key 从管理员界面或本地数据库读取，放环境变量，不提交到 Git、不打印日志。
2. 将需要展示的已发布商品关联渠道；关联 stock location 与销售渠道，核对变体库存、价格、Region 的国家/币种、配送选项。区域须允许当前 TEST 手动付款提供商 `pp_system_default`。不要清空现有订单或库存。
3. 在 `storefront/src/themes/<id>.ts` 导出 `ShopTheme`。所有必填字段见 `types.ts`：id、storeName、seoSiteName、logo.path/alt、7 个 #rrggbb 颜色（background/foreground/primary/primaryForeground/accent/muted/border）、font.body/heading、hero.title/subtitle/ctaLabel/ctaHref、非空 nav、footer.columns/title/links/contactText/copyright；announcement 可选字符串。字体使用系统栈，链接指向实际存在的路由。站内链接由 LocalizedClientLink 加国家前缀。
4. 添加原创本地 `public/themes/<id>/logo.svg`（TEST 店标含 TEST），并在 `src/themes/index.ts` 导入、加入 registry。registry key 必须等于主题 id；纯 `validate.ts` 不依赖 Node，文件存在性只由 `scripts/check-theme.mjs` 检查。不要外部下载字体/图片。
5. 为该实例配置 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=[REDACTED]`、`NEXT_PUBLIC_SHOP_THEME=<id>`、`NEXT_PUBLIC_BASE_URL=https://该店域名`，以及 API origin `MEDUSA_BACKEND_URL`、默认地区 `NEXT_PUBLIC_DEFAULT_REGION=us`。本地 A 用 8000、B 用 `PORT=8001`；生产每域名单独构建，不能把 A 的公开环境构建直接复用给 B。
6. 在 `storefront/src/lib/seo/redirects.json` 新增以 base URL（无结尾斜杠）为键的对象；无旧链接时用 `{}`，有旧链接则配置本店相对路径到目标相对路径映射。
7. 将店面完整 origin 加入 server 的 `STORE_CORS`、`AUTH_CORS`，保留已有 origin，重启 API。不要把服务器秘密环境变量复制到公开主题文件。
8. 先启动 API，再在该店环境执行 `npm run test:unit`、`npm run typecheck`、`npm run build -- --webpack`，成功后 `npm start`（默认8000，可设置 PORT）。每域名运行一个实例；本地双店开发用各自环境执行 `npm run dev`，独立缓存目录由既有 PORT 约定选择。生产部署/域名接入不在本次实测范围。
9. 使用 Node >=22.22.0 的原生 TS 类型擦除加载 registry，不增加桥接依赖。`dev/build/start` 均先验证，不提供默认主题。缺少变量报 `Unknown NEXT_PUBLIC_SHOP_THEME: (unset)`；未知 id 报 `Unknown NEXT_PUBLIC_SHOP_THEME: does-not-exist`；缺失/错误颜色报 `Invalid theme "test-shop-a": colors.primary must be a #rrggbb hex color`；logo 缺文件报 `Invalid theme "test-shop-a": logo.path file does not exist: /themes/test-shop-a/logo.svg`。修正配置再重启。
10. 本地按 Postgres → API → Shop A → Shop B 顺序启动后，在 storefront 执行完整 `npm run e2e`。Playwright 配置沿用外部管理服务的约定（无 webServer），不会自动启动数据库/API。验证双店颜色、链接、SEO 和 TEST 手动支付；结束按 PID 停止全部进程与数据库，恢复旧验收截图。详细实测见 [Task 07](docs/verification/task-07.md)。

Stripe/Adyen starter UI 与依赖已移除，保留 MIT LICENSE 和 storefront README 来源说明；当前只有 TEST 手动付款，真实支付集成待后续决定。

### Task 08：隔离预览导入与中性主题

导入器版本为 `1.2.1`。非空 SKU 仍是变体身份；空 SKU 不再阻断，写入 `null`，在同一 handle 内按折叠大小写后的选项值元组匹配，并添加商品级 `missing_sku` 审核标记。重复非空 SKU（文件内或其他数据库 handle）、重复无 SKU 选项、已发布商品仍阻断整批。无选项商品使用既有默认 Title 选项。所有写入仍为 draft、`needs_review`，没有 `--publish`；发布由 reviewer 在隔离预览库使用 Admin API 手动执行。

仅合成示例（工作目录 `medusa/server`）：

```sh
npm run import:products -- --file /tmp/TEST-products.csv --format shopify --currency usd --download-images
npm run import:products -- --file /tmp/TEST-products.csv --format shopify --currency usd --sales-channel-id sc_TEST --download-images --commit
```

`--download-images` 与 `--attach-image-urls` 互斥。dry-run 仅统计全文件唯一图片 URL 数，不发出图片网络请求；实际下载仅在显式 `--commit` 且计划无阻断时进行。包括 Image Src 与 Variant Image，按 Image Position 排序并在商品内去重。HTTPS、无 URL 凭据、每次尝试20秒、15 MiB上限、最多3次跳转，每跳重新校验地址并固定 DNS 结果，拒绝私有/回环目标；最多4个并发，网络/超时/5xx额外重试2次。仅接收 JPEG/PNG/WebP/GIF/AVIF，Content-Type 与 magic bytes 必须相符。HTTP/回环例外只可由测试注入，CLI 不提供绕过开关。

通过 Medusa File module 上传，传入确定性文件名 `myfy-<源URL的SHA256前16位>.<扩展名>`；默认 local provider 会额外添加时间戳前缀并保存于 `medusa/server/static/`，不修改 provider。`metadata.myfy_import.image_sources` 以完整 URL 哈希为键保存 file ID/上传 URL；复用先 `retrieveFile` 再 `getAsBuffer` 验证文件存在，重复提交也检查文件，缺失则重新下载。工作流失败后已上传但未关联的文件可能残留，需 reviewer 检查；不自动删除未知文件。

2.22.7 的实际工作流 `CreateProductWorkflowInputDTO` 使用 Product DTO，接受图片 `{url,metadata}`，保存 `alt/source_position/source_url_sha256`；另存 `image_alt` 映射兼容店面。变体工作流输入不接受图片关联，使用变体 `metadata.myfy_import.image_urls` 保存上传 URL，店面选择变体时读取该字段。第一张成功图片作为 thumbnail。单图失败不会阻断商品写入，仅省略失败图片，报告只记录 `{handle,position,code}` 及下载/复用/失败计数，不含源 URL；部分失败清除完成哈希，以便下次重试。下载模式替换 `external_images` 为 `images_downloaded`，失败另标 `image_download_failed`，仍需人工审核。

描述保留原始 HTML（独立256 KiB上限，整体CSV仍受原有限制），不在导入时执行。店面服务端用精确锁定的 `sanitize-html@2.17.0` 消毒，移除主动内容和样式属性，HTTPS图片懒加载；正文位于图库/操作区下方全宽区域，表格局部横向滚动。无标签文本保留换行。SEO/JSON-LD/Markdown 使用折叠空白后的纯文本，meta上限160字符，JSON-LD/Markdown上限5000字符。

预览构建选择 `NEXT_PUBLIC_SHOP_THEME=preview-neutral`，名称 Store Preview，使用本地 PREVIEW SVG、系统字体及中性配色；页脚注明非正式商店、USD。主题可选 `home.featuredTitle/featuredSubtitle` 控制首页文案，TEST主题保留TEST文案；首页按创建时间倒序展示最多8件商品。远程图片保留 localhost，并允许 cdn.shopify.com 以及 `MEDUSA_BACKEND_URL` 的非 localhost 主机。

本任务不运行真实导入、不启动数据库/API/Next 服务。实测边界及构建警告见 [Task 08 验证记录](docs/verification/task-08.md)。`.import-reports/` 和 `medusa/server/static/` 均被 Git 忽略，禁止提交真实CSV、图片、报告、数据库和凭据。


Task 08 pass 2：Shopify `Variant Inventory Tracker` 列存在且为空时写入 `manage_inventory:false`；非空时为 true。仅跟踪库存且 policy 列存在、有明确值时，`continue`/`deny` 分别设置 `allow_backorder:true/false`。缺少 tracker 列不更改库存设置，缺少 policy 列不更改 backorder；不创建库存数量，原数量仍只存 metadata，保留 `inventory_unverified`。catalog-v1 有等价的显式列 `Inventory Police`（1 跟踪、2 不跟踪），跟踪时 `Inventory Police Type` 的 1 允许缺货购买、2/3 不允许；3 不触发自动下架，发布仍须人工处理。catalog_v1 空值/未知值保持原行为，不猜测跟踪状态。版本进入内容哈希，旧导入会重新计划为 update（已发布商品的保护仍然有效）。

`/store` 改为服务端 Store API 列表，支持 `sortBy=relevance|created_at|price_asc|price_desc|title` 和 `page`；无查询的 Relevance 按最新排序。计算价格排序读取所有匹配分页后排序，其他排序由 API 分页。导航搜索链接到 `/search?q=...`，无需搜索索引或额外后端模块，InstantSearch 依赖及专用组件已移除。列表使用显式轻量字段（无 description/原始导入 metadata）；详情、SEO/JSON-LD/Markdown 仍读取完整描述；sitemap 延用已有轻量字段。

图库只显示一张主图，支持可滚动缩略图、前后按钮和键盘左右键，保留变体图片过滤。移动端导航仅保留菜单、logo、购物车，主题链接进入菜单；移动操作区改为正常文档流，避免遮挡图库或正文。描述区标题为 Description，居中最大宽度 760px。首页八件精选下新增 View all products 链接。

## 后续加固与 2.23.1 升级记录

- **依赖升级与安全修复**：后端升级至 Medusa `2.23.1` + `vite@8.4.0`（消除高危与 `i18next`/`uuid`/`esbuild` 漏洞），新增 `server/.npmrc`（`legacy-peer-deps=true`）兼容 npm 10/11 `npm ci`；前端升级至 `next@16.4.6`、`sanitize-html@2.18.2` 与 `@medusajs/*@2.23.1`，移除未使用的 `pg`/`@radix-ui/react-slider`/`qs`，前端 `npm audit` 0 漏洞。
- **正文内嵌图本地化与排版**：导入器（`1.2.2`）在 `--download-images` 模式下会使用同一套 SSRF/魔数/复用管线一并下载并重写 `Body (HTML)` 中的 `<img src>`，与主图去重；前端消毒器仅对显式配置的本机 `localhost/127.0.0.1` `/static/` 放行 `http:`，同时补齐 `dl/dt/dd` 规格表与移动端固定底栏留白。
- **多店构建、容错与本地预览**：`next.config.js` 支持 `NEXT_DIST_DIR` 及任意 `PORT` 独立构建目录，并兼容 `NEXT_PUBLIC_MEDUSA_BACKEND_URL` 远程图片白名单；`middleware.ts` 刷新区域缓存改为原子替换并增加 5 秒超时与旧缓存降级；`docker-compose.yml` 升级至 `postgres:17`，新增 `medusa/tools/restore-preview.ps1` 与 GitHub Actions `.github/workflows/ci.yml`。

## AI 原生能力与新加坡公网 Demo 套件

- **生产基础设施模块**（`server/medusa-config.ts` 按环境变量零侵入启用）：
  - `pgvector/pgvector:pg17` 向量 + `pg_trgm` 混合检索数据库
  - Redis 7 生产四件套（Event Bus、Cache、Locking、Workflow Engine）
  - Cloudflare R2（S3 兼容存储，`acl: false`，零出站流量费）
  - [支付宝正式收款](docs/alipay-production.zh.md)：电脑和手机网站支付、RSA2 验签、按店回跳、重复通知与退款对账。正式商户未配置时不提供支付宝；旧模块名仅用于兼容地区和历史订单。
  - Mailpit 交易邮件模块（`src/modules/mailpit-notification` + `order.placed` 订阅器，Web UI 实时查看订单确认与 AI 异常日报邮件）
- **4 大核心 AI 工程能力**（统一适配 DeepSeek / OpenAI / Gemini，无 Key 时自动降级至确定性离线模式）：
  1. **前台 Hybrid RAG + MCP 导购助手**：`POST /store/myfy/chat` + 前台悬浮聊天组件，支持渠道隔离检索（RRF 融合）、实时预算查价、`/buy/` 一键结账卡片、鉴权订单查询与 Prompt Injection / IDOR 安全护栏；同步为 `/ucp/mcp`、`/buy/[items]`、`/api/ai-chat` 增加限流保护。
  2. **后台 Text-to-Analytics 经营助手与异常巡检**：`POST /admin/myfy/ai/analytics-copilot`、`POST /admin/myfy/ai/anomaly-digest` 与每日定时任务 `src/jobs/daily-anomaly-digest.ts`，通过受控工具调用 20 位 BigInt 精确聚合引擎（绝不拼任意 SQL、绝不跨币种相加），支持多店对比、异常检测、Markdown 周报导出与 Mailpit/Webhook 推送。
  3. **后台 Catalog SEO & 多模态上架审核工作台（HITL）**：`/app/ai-catalog` + `GET/POST /admin/myfy/ai/catalog-enrichment` + `POST .../apply`，自动诊断缺失 SKU/价格/库存/SEO 风险，结合视觉模型（Gemini/OpenAI）生成 Before/After 提案，必须人工批准才写入或发布。
  4. **AI Trace 可观测面板与自动化评测（Eval）**：`/app/ai-traces` 持久化记录并可视化每次调用的 RAG 命中分数、Tool Calling 轨迹、Guardrail 拦截事件、延迟与 Token 消耗；`npm run eval:ai` 运行 16 项黄金评测集并接入 GitHub Actions CI。
- **双品牌旗舰主题与新加坡公网部署**：新增 `forlz-north` / `forlz-craft` 双品牌主题及全套生产 `Dockerfile`、`docker-compose.prod.yml`、`deploy/Caddyfile` 与 [`deploy/DEPLOY_SINGAPORE.md`](deploy/DEPLOY_SINGAPORE.md)。
