# Task 05 — Per-shop SEO 实测

日期：2026-11-17（Asia/Shanghai）。起点 `0b44c93`，始终在 `feat/medusa-platform`，未 push、未切分支、未修改 backend。版本：Node **24.22.1**、npm **11.21.1**、Medusa **2.22.7**、Next **16.3.8**、React **19.0.5**、Playwright **1.65.1**、系统 Chrome **156.0.8078.47**、PostgreSQL **17.12**。无新增依赖。

## 已写代码

- `/sitemap.xml` 动态读取当前 key 的 Store products，按实际返回条数推进 offset，每页请求100，无总数截断；额外检查可选 status。中途空页明确报错，不发布截断 sitemap。分页237件、后端每页缩至37件由离线测试覆盖，实际数据库只有两件已发布商品。
- 集合不是渠道实体；仅从本店已发布商品的 collection 关系推导。本店没有已发布商品的集合不进入 sitemap，直接打开也404。本机新建 `test-seo-shop-a` / `test-seo-shared` 合成集合，分别关联已有 A 专属 / 共享商品；不修改商品发布状态/价格/库存，不清库。seed 限本机55432/myfy、幂等且拒绝覆盖其他集合分配，连续执行两次通过。
- 商品与集合统一无前缀 canonical、OG URL、sitemap URL。无前缀路径内部 rewrite 到默认地区；区域购物页保留。集合嵌套商品路径301到 `/products/{handle}`（集合名不校验，终点由商品渠道校验）。每店 origin 键的 JSON redirect 表含 A-only TEST 示例，B 不生效；Next 在 localhost 返回相对 Location，合法且测试按 URL 解析比较。
- metadata SEO override → 商品名/纯文本描述约160字符 → 店铺 fallback；OG website、Twitter summary，有实际商品图片才输出图片。删除 starter 全局示例分享图，避免无图商品继承假图片。集合有 title、description、canonical、OG。
- JSON-LD 为 Product，真实 calculated_price 的币种和主币单位金额字符串；每个有价变体一条 Offer，SKU 在单变体 Product / Offer 上。默认地区之外的 UI 页面仍为默认地区 canonical 获取价格。无价时省略 offers；始终不输出 availability，不推断库存、品牌、condition、配送或退货政策。JSON.stringify 后转义 `<`，防止 `</script>` 注入。
- cart、checkout、account、order 的布局覆盖全部子页为 noindex,nofollow；robots 同时 disallow 前缀/无前缀路径，声明绝对 Sitemap。禁爬可能阻止爬虫读取 noindex，不将其视为访问控制。
- 关闭流式 metadata（htmlLimitedBots 匹配全部 UA），使 metadata 的 notFound 在发出响应前解析，实际未知商品/集合路径404；避免普通 Chrome UA 获得软404。
- Shopify/Catalog v1 SEO 字段映射 + 原始保留，版本1.1.0导致既有草稿首次重导入更新一次，之后稳定 hash；未批量重导入已有草稿。详见 import.md。

## 单元测试

实际命令（仓库根目录）：

```bash
npm --prefix medusa/server run test:unit > /tmp/myfy-task05-server-unit.log 2>&1
npm --prefix medusa/server run typecheck
npm --prefix medusa/storefront run test:unit
npm --prefix medusa/storefront run typecheck
```

实际结果：server **31 pass / 0 fail**（包含 Shopify/Catalog v1 SEO 映射、空值和原文保留）；storefront **5 pass / 0 fail**（copy fallback/override、价格有/无/零/币种与无库存推断、script 闭合转义、跨店 redirect、237件分页和提前空页）。两侧 typecheck 退出0；加入集合 seed 后 server typecheck 再次通过，最终 e2e 前 storefront typecheck 再次通过。

保留 Node `MODULE_TYPELESS_PACKAGE_JSON` 提示（Node 内置 TS type stripping 将纯工具文件重解析为 ESM），未为隐藏提示改变现有 CommonJS 配置。未运行 production build，也未并行重型构建。

## 集成测试（隔离库）

启动命令（独立终端，顺序 Postgres → API ready → A ready → B ready）。凭证只在进程环境读取，值 `[REDACTED]`，未打印：

```bash
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
# medusa/server/
env -u PORT npm run dev > /tmp/myfy-task05-medusa.log 2>&1
# readiness
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:9000/health
# medusa/storefront/，Shop A 终端
set -a
source ../server/.env
set +a
export PORT=8000 NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 NEXT_PUBLIC_DEFAULT_REGION=us NEXT_PUBLIC_BASE_URL=http://localhost:8000
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL")
npm run dev > /tmp/myfy-task05-shop-a.log 2>&1
# readiness
curl -s -o /tmp/myfy-task05-sitemap-a.xml -w '%{http_code}\n' http://localhost:8000/sitemap.xml
# medusa/storefront/，Shop B 终端
set -a
source ../server/.env
set +a
export PORT=8001 NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 NEXT_PUBLIC_DEFAULT_REGION=us NEXT_PUBLIC_BASE_URL=http://localhost:8001
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop B' AND revoked_at IS NULL")
npm run dev > /tmp/myfy-task05-shop-b.log 2>&1
# medusa/server/；第一轮无集合回归后补 fixture，再做最终验证
npx medusa exec ./src/scripts/seed-seo.ts > /tmp/myfy-task05-seed.log 2>&1
npx medusa exec ./src/scripts/seed-seo.ts > /tmp/myfy-task05-seed-repeat.log 2>&1
# 仓库根目录
node medusa/storefront/tools/verify-seo.mjs > /tmp/myfy-task05-integration.log 2>&1
```

两次 seed 的业务输出相同：

```text
test-seo-shop-a: TEST collection linked (idempotent)
test-seo-shared: TEST collection linked (idempotent)
```

最终 integration 退出0：

```text
Shop A: sitemap 5 absolute URLs; no drafts; robots/private noindex; 404s; canonical; Store API offers 25.00 USD, 20.00 USD OK
Shop B: sitemap 3 absolute URLs; no drafts; robots/private noindex; 404s; canonical; Store API offers 25.00 USD, 20.00 USD OK
Shop A-only redirect and collection/product canonical redirect: 301 OK; Shop B hidden product: 404 OK
```

脚本逐项与实时 Store API USD region 的每个变体 SKU/金额/币种比较，非硬编码价格猜测。A 包含 test-shop-a-only/test-shared，两店均不含任何 test-import-/test-catalog- 草稿。共享集合两店200且 canonical/OG 正确，A 集合在 B 为404。未知无前缀路径、未知前缀/无前缀商品/集合、`.well-known/test-missing` 为404。cart/account/account-orders/checkout/order-confirmed/order-transfer-accept 均有 noindex,nofollow；空购物车 checkout 返回404是 starter 原行为，有购物车 checkout 由 Chrome 正向验证。商品/集合无 noindex。

初次 curl 实测摘录：

```text
product 200
/products/test-missing 404
/collections/test-missing 404
/test-unknown 404
/us/products/test-missing 404
/checkout 404
/cart 200
/account 200
```

开发失败透明记录：第一次 integration 错将 Location 必须为绝对路径作断言，收到 `/products/test-shop-a-only` 后改为 URL 解析比较；HTTP 实际一直为301。第一次写集合 seed 因工作目录与路径重复未写入文件，exec 退出1；修正路径后创建、typecheck、两次 seed 均成功，无该失败引起的数据库写入。首次本地 commit 因环境没有 git identity 失败，后续仅以单次 `git -c user.name=Codex -c user.email=codex@localhost commit ...` 沿用仓库上一提交作者信息，未修改全局配置。

## 真实浏览器验证

```bash
npm --prefix medusa/storefront run e2e > /tmp/myfy-task05-e2e.log 2>&1
# 加入正向集合断言后的最终完整套件：
npm --prefix medusa/storefront run e2e > /tmp/myfy-task05-e2e-final.log 2>&1
git checkout -- medusa/docs/verification/task-03/ medusa/docs/verification/task-04/
```

系统 Chrome，1 worker、无 skip/retry、trace/video关闭。初次完整套件 **3 passed (1.1m)**；增加集合后最终输出：

```text
Running 3 tests using 1 worker
TEST order #20: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
✓ native promotions, admin search and customer order ownership (31.9s)
✓ per-shop sitemap, product SEO and checkout noindex (6.9s)
Created synthetic order: order_01M7K8CKYM0JAESMHPKXW3RTEY; shipping $5.00; provider pp_system_default
Admin capture confirmed in real UI for order_01M7K8CKYM0JAESMHPKXW3RTEY
✓ published channel isolation, guest manual checkout, admin capture (14.1s)
3 passed (53.7s)
```

NO_COLOR/FORCE_COLOR 环境 warning 仍存在。两轮创建合成订单 #18–#21、合成客户与购物车，Task 03 手动支付 capture 经过后台 UI，无真实支付；未清库。历史 Task 03/04 截图最终已恢复。

截图均为最终 Chrome 套件，已人工查看，无凭证：

- [sitemap-shop-a.png](task-05/sitemap-shop-a.png)：Chrome 直接打开 XML，5个本店绝对 URL。
- [sitemap-shop-b.png](task-05/sitemap-shop-b.png)：3个 URL，无 A 商品或集合。
- [product-head-seo.png](task-05/product-head-seo.png)：**从真实页面 DOM 读取** canonical/meta/JSON-LD 后用 textContent 渲染的审计摘要，不是浏览器 DevTools，也不是商品视觉设计。价格25.00/20.00 USD、无图片、无 availability。
- [checkout-noindex.png](task-05/checkout-noindex.png)：真实有购物车 checkout；截图本身不显示 head，noindex,nofollow 由同一测试 DOM 断言验证。测试未填地址，不声称完成本次 checkout。

## 停止与审计

按 PID 关闭本次进程（包含 Medusa watcher 重启后的子进程），未 broad pkill：

```bash
kill -TERM 295990 295997 296010 296249 296256 296269 295827 300322 302004
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
for port in 9000 8000 8001; do curl --max-time 3 -s -o /dev/null -w "port $port HTTP %{http_code}\n" "http://localhost:$port/health"; done
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
git diff --check
git diff 0b44c93 -- backend/
git status --short
```

实际关闭输出：

```text
waiting for server to shut down.... done
server stopped
port 9000 HTTP 000
port 8000 HTTP 000
port 8001 HTTP 000
127.0.0.1:55432 - no response
```

curl/pg_isready 非零是预期停止证据。Playwright contexts/browser 随 runner 退出；本次记录的服务 PID 复查无存活。运行日志仅 /tmp，不提交运行报告/日志（此验证文档和截图除外）。最终扫描跟踪文件名及本地 server/.env 中非占位敏感值、长 pk_/sk_、私钥标记：`Tracked forbidden paths: 0 ; secret-content hits: 0`。首次扫描因 storefront/.env.local 不存在而中断（两店实际均由环境变量启动），加入文件存在性判断后完整扫描通过；环境模板无密钥，CSV 仅既有 synthetic fixtures。最终 `git diff --check` 和 `git diff 0b44c93 -- backend/` 空、`git status --short` 空。


## 独立复跑（审查方，同一隔离栈）

Codex 提交 `b0577eb` 后，审查方重新启动 Postgres → Medusa → Shop A :8000 → Shop B :8001，实际执行：

```text
server: typecheck 0；test:unit pass 31 / fail 0；seed-seo.ts 再次运行 → 两个 TEST collection "linked (idempotent)"
storefront: typecheck 0；test:unit pass 5 / fail 0
node medusa/storefront/tools/verify-seo.mjs:
Shop A: sitemap 5 absolute URLs; no drafts; robots/private noindex; 404s; canonical; Store API offers 25.00 USD, 20.00 USD OK
Shop B: sitemap 3 absolute URLs; no drafts; robots/private noindex; 404s; canonical; Store API offers 25.00 USD, 20.00 USD OK
Shop A-only redirect and collection/product canonical redirect: 301 OK; Shop B hidden product: 404 OK
npm run e2e（系统 Chrome）: 3 passed (49.0s)（Task 03 / 04 / 05 全部通过，之后恢复 task-03/04 截图）
```

审查方另用 curl 独立核对：
- Shop A sitemap：`/`、`/products/test-shop-a-only`、`/products/test-shared`、`/collections/test-seo-shop-a`、`/collections/test-seo-shared`；Shop B sitemap：`/`、`/products/test-shared`、`/collections/test-seo-shared`，均为各自 base URL 的绝对地址，无草稿。
- A `/products/test-old-handle` → 301 `http://localhost:8000/products/test-shop-a-only`；A `/collections/test-seo-shop-a/products/test-shop-a-only` → 301 同上；B 同一旧地址 → 404（重定向表按店铺区分）。
- 404 状态码：`/products/nope-xyz`、`/collections/nope-xyz`、`/totally/unknown`、`/us/products/nope`、B 的 `/products/test-shop-a-only`。
- 商品页 canonical 为 `/products/test-shop-a-only`（带 `/us` 前缀的地址也指向不带前缀的规范地址）；JSON-LD offers `TEST-0-Large 25.00 USD`、`TEST-0-Small 20.00 USD`，与 Store API calculated_price（25 / 20 usd）一致，无 availability。
- noindex：`/us/cart`、`/us/account`、order 页为 `noindex, nofollow`；`/us/checkout` 与 `/checkout`（无购物车时）实际输出 `noindex`。

复跑发现的缺口：不存在的订单 `/us/order/order_x/confirmed` 显示 “Page not found” 但 HTTP 状态为 **200**（软 404，页面带 noindex）。导入器更新时会用来源 CSV 的 SEO 值覆盖 metadata `seo_title`/`seo_description`，来源为空时也会写入空字符串，可能覆盖后台手动修改的 SEO 文案。`htmlLimitedBots: /.*/` 让所有 UA 都在流式输出前解析 metadata/notFound，以保证真实 404 状态，代价是失去流式首屏。之后停止全部服务：端口 9000/8000/8001 HTTP 000，Postgres no response。

## 未验证

真实 Google indexing / Search Console、生产域名/HTTPS、hreflang/multi-locale（本次不输出 hreflang）、真实图片 SEO、Google Rich Results 结构化数据校验工具、性能/Core Web Vitals、Windows/Docker、production build/运行。未向搜索引擎发送任何请求，无远程图片下载。数据库实测商品数量很少，>100分页仅纯函数验证，未做大规模负载或 sitemap 50,000 URL 拆分。导入 SEO mapping 单元验证，未用真实 CSV、未重新导入既有草稿、未用管理员 UI 验证 metadata override 编辑流程。Shopify 嵌套路径仅301兼容，不验证集合归属；商品/集合政策之外的 starter 搜索、UCP、Markdown 等能力不宣称全面 SEO 审计。
