# Task 07 — 第二轮实际验证

日期：2026-11-17（Asia/Shanghai）。分支 `feat/medusa-platform`；起点包含第一轮 cf391be/aef2eaa/db64650。本轮不 push、不切分支、不修改 backend，不清库；仅本机 55432 隔离数据库和合成 TEST 数据。Node 24.22.1、npm 11.21.1、Next 16.3.8、React 19.0.5、Medusa 2.22.7、Playwright 1.65.1、系统 Chrome 156.0.8078.47、PostgreSQL 17.12。

## 已写代码

- 拆分 types、两份独立主题、纯 validate、registry。逐字段校验所有必填项，明确路径；registry key 与 id 对照。纯模块不导入 fs/path；只有 Node `scripts/check-theme.mjs` 检查 public 下 logo 文件。Node 原生 TS 擦除，无新增依赖。dev/build/start 的 npm pre-hook 和 Next config 使用同一 registry/validator；无默认主题。
- Tailwind shop 颜色/字体 token 映射 root inline CSS variables；无 `:root` 硬编码主题兜底。header 显示本店 logo+店名、配置导航；hero 文案与站内 CTA、footer 栏目/联系文字/版权来自主题，支持可选 announcement。链接改用已有 store/search/account/cart，站内地址保留国家前缀。
- 共用 Button 的 primary 样式用于加入购物车和结账按钮。Shop B 商品内容与卡片保持白底深色文字；页面背景、header、footer 为深棕。标题使用配置字体。
- 商品/集合 openGraph 显式添加本店 siteName，根 title template 保留。未改 canonical/JSON-LD 业务含义。
- 修复第一轮破坏的手动付款：从 cart 的 pending payment_sessions 查找手动 session，保留地址/配送准备检查、提交中状态及错误提示，调用 `placeOrder()`。原 stub 依赖调用方未传的 paymentSession，并错误传 cart 对象作为 placeOrder 的参数。
- 删除未引用的 payment-return route 和 medusa-cta 组件；Review 的旧品牌文案跨两行，已改明确 TEST 提示；商品 Shipping & Returns 改为 TEST 无真实配送/退换货声明。

移除依赖（第一轮 package/lock 已移除，本轮复核）：`@stripe/react-stripe-js`、`@stripe/stripe-js`、`@adyen/adyen-web`。相对 e574d8e 删除的网关文件：`src/lib/data/adyen.ts`、`src/lib/util/payment-error.ts`、`payment-button/adyen-payment-button.tsx`、`payment-wrapper/stripe-wrapper.tsx`、`src/app/api/payment-return/route.ts`；payment wrapper/button/container 保留手动路径。MIT LICENSE 和 storefront README 源码来源保留。

```bash
cd medusa/storefront
npm ls @stripe/stripe-js @adyen/adyen-web
rg -n -i 'stripe|adyen|medusa store|powered by|medusajs.com' src
# 增补跨行扫描，避免漏掉 JSX 中换行的旧品牌：
rg -n -U -i 'medusa\s+store|powered\s+by|stripe|adyen|medusajs.com' src
```

实际 npm 输出 `@dtc/storefront@1.0.3` / `└── (empty)`（空结果退出1）；两次 rg 无匹配（退出1）。没有需要豁免的 src 残留。

## 单元测试

实际执行 `npm --prefix medusa/storefront run test:unit`：**22 tests / 22 pass / 0 fail / 0 skipped**，最后一次 94.543116ms，原先只有5个。包括原5个 SEO 测试，加两店合法/registry、unknown/unset、缺店名/primary、错误 hex/href、空 footer/nav、越界 logo、id 不匹配、缺字体/hero、footer 链接、announcement 类型、临时空 public 目录缺 logo。

`npm --prefix medusa/server run test:unit`：**38 tests / 38 pass / 0 fail / 0 skipped**，387.876942ms。两侧 `npm run typecheck` 退出0。Node 单元测试仍有 `MODULE_TYPELESS_PACKAGE_JSON` 重解析 ES module 提示；未为消除提示改变整个项目模块类型。

## 集成测试

实际启动与执行（密钥在 Node 子进程环境中传递，未打印、未落入跟踪文件）：

```bash
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
# medusa/server/
env -u PORT npm run dev > /tmp/task07-server.log 2>&1
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:9000/health
# 200 后，由 /tmp/task07-start.cjs 启动两店 npm run dev：
node /tmp/task07-start.cjs
# medusa/storefront/
node tools/verify-theme-startup.cjs
node tools/verify-seo.mjs
node tools/verify-order-seo.mjs
# 仓库根目录，只读，不加 --seed：
node medusa/server/tools/verify-analytics.mjs
```

启动脚本用 `parseEnv(readFileSync('medusa/server/.env','utf8'))` 读 DATABASE_URL，`execFileSync('/usr/lib/postgresql/17/bin/psql', [DATABASE_URL, '-At', '-c', "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL"])` 读取 A key，B 查询 title=`TEST Shop B`。调用 spawn('npm',['run','dev'])，cwd=medusa/storefront；每店环境为 `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=[REDACTED]`、`NEXT_PUBLIC_SHOP_THEME=test-shop-a/test-shop-b`、`NEXT_PUBLIC_BASE_URL=http://localhost:8000/8001`、`PORT=8000/8001`、`MEDUSA_BACKEND_URL=http://localhost:9000`。先发起 A，再 B；启动脚本没有等待 A HTTP ready 才发起 B，两店 HTTP 200 后才浏览器验收。未并行生产构建。Playwright 原配置没有 webServer，沿用外部管理服务方式，没有声称 e2e 自动启动 API/DB。

verify-seo：A sitemap 5 URL、B 3 URL，draft 排除、robots/private noindex、真实404、canonical、Store API 25/20 USD offers、A-only 301 均通过。verify-order-seo：8条未知订单/transfer URL 均404，带/不带国家前缀且有/无购物车的 checkout 全部200 + noindex,nofollow。verify-analytics（只读，运行在最终套件中途）：API=SQL；All shops EUR 1单/28，USD 33单/957.5；A USD 32单/927.5；B EUR 1单/28、USD 1单/30。匿名401、无效时区/渠道400、payment status 和 CSV header 检查通过。套件继续生成新订单，因此该只读快照不等于最终订单总数。

### 12项启动负例

`node tools/verify-theme-startup.cjs` 在临时副本复制真实 registry/validator/hooks/logo，并链接既有 node_modules。invalid 只改副本 primary，missing-logo 只删副本 SVG，finally 删除副本；没有修改正在运行的主题。

```text
dev / unset: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: (unset)
build / unset: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: (unset)
start / unset: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: (unset)
dev / unknown: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: does-not-exist
build / unknown: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: does-not-exist
start / unknown: exit 1; Unknown NEXT_PUBLIC_SHOP_THEME: does-not-exist
dev / invalid: exit 1; Invalid theme "test-shop-a": colors.primary must be a #rrggbb hex color
build / invalid: exit 1; Invalid theme "test-shop-a": colors.primary must be a #rrggbb hex color
start / invalid: exit 1; Invalid theme "test-shop-a": colors.primary must be a #rrggbb hex color
dev / missing-logo: exit 1; Invalid theme "test-shop-a": logo.path file does not exist: /themes/test-shop-a/logo.svg
build / missing-logo: exit 1; Invalid theme "test-shop-a": logo.path file does not exist: /themes/test-shop-a/logo.svg
start / missing-logo: exit 1; Invalid theme "test-shop-a": logo.path file does not exist: /themes/test-shop-a/logo.svg
```

所有12次都在 npm pre-hook 退出1，尚未进入 Next 启动/构建。未设置与未知配置不会被默认主题掩盖。

## 真实浏览器验证

系统 Chrome，1440×1100、单 worker、trace/video关闭。执行三次完整 `npm run e2e`，不是只跑 Task07。首次 **5 passed / 1 failed (5.4m)**：Task04 在原 stub 的禁用 Place order 等待240秒超时；由此发现并修复付款问题，未修改任何旧业务测试断言。同轮后续 Task03 已完成真实手动下单/后台 Capture；主题两店均通过。随后对最终代码重跑全套，结果见下。

```text
Running 6 tests using 1 worker

(node:345422) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 e2e/analytics.spec.ts:8:1 › admin analytics matches API for all shops and Shop A (2.0s)
TEST order #35: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
  ✓  2 e2e/discounts-orders.spec.ts:60:1 › native promotions, admin search and customer order ownership (36.1s)
  ✓  3 e2e/seo.spec.ts:7:1 › per-shop sitemap, product SEO and checkout noindex (7.9s)
Created synthetic order: order_01M7KBDYP1T3AYS4A5XXHJVQKG; shipping $5.00; provider pp_system_default
Admin capture confirmed in real UI for order_01M7KBDYP1T3AYS4A5XXHJVQKG
  ✓  4 e2e/storefront.spec.ts:13:1 › published channel isolation, guest manual checkout, admin capture (13.5s)
Shop A ALL console/page errors: []
  ✓  5 e2e/themes.spec.ts:12:3 › Shop A theme, links, SEO and manual checkout (14.4s)
Shop B ALL console/page errors: []
  ✓  6 e2e/themes.spec.ts:12:3 › Shop B theme, links, SEO and manual checkout (13.5s)

  6 passed (1.5m)
```

Task03–06 旧 specs 未修改。Task07 直接导入两份主题作单一真源，断言4个 CSS variables、双店差异、header 实际 background 和 add-to-cart 实际 primary RGB、店名/logo 排他、全部 header/footer 实际 href HTTP200、产品/集合 title 与 og:site_name、本店 home/product/cart/checkout 无旧品牌。A 手动支付选项可选并到 review、Place order 可用；主题测试不下单，完整下单/后台 Capture 由 Task03/04覆盖。

Console-error inventory：主题测试从首次导航前监听至购物车/checkout/Review，收集所有 console.error 及 pageerror。Shop A `[]`；Shop B `[]`；两店请求 URL 中 stripe/adyen 命中均 `[]`。这是两条主题浏览器用例的完整捕获，不声称其他后台测试零 console error。Playwright runner 有 NO_COLOR/FORCE_COLOR 提示；首次失败的 Chrome 进程 stderr 有本机无 system D-Bus 提示，不是网页 console.error。

### 截图人工检查

五张均 fullPage，本轮已逐张查看，并对最终重跑截图制作临时缩略总览再次检查（总览只在 /tmp，不作为验证截图提交）。

- [shop-a-home.png](task-07/shop-a-home.png)：淡蓝背景、蓝色 TEST A logo、深蓝 Georgia 衬线标题及蓝色 CTA；两个白色 TEST 商品卡片，底部 Explore/Help 和 TEST 联系文字清楚。
- [shop-b-home.png](task-07/shop-b-home.png)：深棕背景、铜色 TEST B logo/CTA、米白无衬线标题与页脚；一个白色商品卡片，名称/价格深色，不是白字白底。
- [shop-a-product.png](task-07/shop-a-product.png)：浅蓝头尾、白色商品区，深色衬线标题、25 USD、蓝色 Add to cart。TEST Large 选中。
- [shop-b-product.png](task-07/shop-b-product.png)：深棕头尾、白色商品区，深色无衬线标题/价格/规格，铜色 Add to cart 配深色文字，可读。
- [shop-a-checkout.png](task-07/shop-a-checkout.png)：白底深字、衬线分节标题；合成地址、TEST / Manual Payment、$25商品+$5配送=$30、蓝色可用 Place order；无卡输入及旧品牌法律声明。

TEST 数据没有商品实拍图，目录显示内置空图占位、商品中部留白；这是数据缺图，不是外部图下载失败。本轮未添加图片、字体下载。视觉检查只确认上述桌面视图的基本可读性，不等于 WCAG 审计。

完整套件后已执行：

```bash
git checkout -- medusa/docs/verification/task-03/ medusa/docs/verification/task-04/ medusa/docs/verification/task-05/ medusa/docs/verification/task-06/
```

### 生产构建及启动

两个开发店面按 PID 停止后，API/DB 保持运行，执行 `node /tmp/task07-build.cjs`。该脚本按上面的 psql 查询读取 A key，仅传入子进程环境，实际运行 `npm run build -- --webpack`（PORT=8000、theme=test-shop-a、baseURL=http://localhost:8000），输出只写 /tmp/task07-build.log。结果 **exit0**，`Compiled successfully in 11.3s`，TypeScript与静态生成完成。仍有 middleware→proxy 约定弃用、Node MODULE_TYPELESS_PACKAGE_JSON 提示；本轮日志没有 `process.cwd` / Edge Runtime 警告。

随后实际执行：

```bash
node /tmp/task07-smoke-start.cjs a start
# A /us HTTP200 后才启动 B
node /tmp/task07-smoke-start.cjs b dev
npx --no-install playwright test e2e/themes.spec.ts
```

A 使用 `npm start` 运行生产构建，B 使用 dev，主题环境和 key 按前述规则分别传入。结果 **2 passed (21.2s)**：A 2.7s、B 17.8s，两店 console/page errors 仍为 `[]`。这验证了生产启动与 A 浏览器流程，不代表生产部署。随后另用 Playwright 访问 B TEST Large 商品、加购物车、打开 checkout，截取 `/tmp/task07-b-cart.png` 与 `/tmp/task07-b-checkout.png` 并实际查看：购物车白色商品/摘要卡片、深字/铜色按钮清楚；结账白色表单/深字、铜色 Continue to delivery 清楚。这两张临时审阅图不提交；未在 B 下单。

首次停服已验证9000/8000/8001 HTTP000、Postgres no response。最终检查补上显式“另一店 logo 数量为0”断言后，再严格按 **Postgres → API health200 → A生产/us200 → B开发/us200** 顺序重启，执行第三次完整 `npm run e2e`。最后一轮输出及停服如下。

```text
Running 6 tests using 1 worker

(node:351192) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
  ✓  1 e2e/analytics.spec.ts:8:1 › admin analytics matches API for all shops and Shop A (6.4s)
TEST order #37: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
  ✓  2 e2e/discounts-orders.spec.ts:60:1 › native promotions, admin search and customer order ownership (18.6s)
  ✓  3 e2e/seo.spec.ts:7:1 › per-shop sitemap, product SEO and checkout noindex (2.1s)
Created synthetic order: order_01M7KBQ3NBPZ07BBGWEG44PKMC; shipping $5.00; provider pp_system_default
Admin capture confirmed in real UI for order_01M7KBQ3NBPZ07BBGWEG44PKMC
  ✓  4 e2e/storefront.spec.ts:13:1 › published channel isolation, guest manual checkout, admin capture (7.1s)
Shop A ALL console/page errors: []
  ✓  5 e2e/themes.spec.ts:12:3 › Shop A theme, links, SEO and manual checkout (2.2s)
Shop B ALL console/page errors: []
  ✓  6 e2e/themes.spec.ts:12:3 › Shop B theme, links, SEO and manual checkout (13.6s)

  6 passed (50.8s)
```

最后一轮生成合成订单 #37（优惠/归属）、#38（guest/后台capture）。此前首次失败轮后续生成#34，第二轮生成#35/#36；不清库、不重置库存。所有截图最终来自第三轮（A生产/B开发）；画面与上述描述一致。

## 停止与审计

用 `/tmp/task07-stop.cjs` 从指定根 PID 的 ps 父子关系收集全部子进程，再逐 PID SIGTERM；未使用 broad pkill。初次开发店面停止 PID：338400,338408,338475,338476,338477,338478,338490,338497,338524,338534。

生产冒烟结束第一次全停 PID：348775,348834,338236,338247,338248,338264,339566,348795,348796,348803,348854,348855,348862,348875。

最终完整套件后的全部服务 PID：350987,351038,350775,350778,350789,350790,350812,351007,351008,351015,351058,351059,351066,351085,351346。浏览器在 finally/runner 退出时关闭。

```bash
git checkout -- medusa/docs/verification/task-03/ medusa/docs/verification/task-04/ medusa/docs/verification/task-05/ medusa/docs/verification/task-06/
node /tmp/task07-stop.cjs 350987 351038 350775
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
for port in 9000 8000 8001; do curl --max-time 3 -s -o /dev/null -w "port $port HTTP %{http_code}\n" "http://localhost:$port/health"; done
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
git diff --check
git diff e574d8e -- backend/
```

```text
waiting for server to shut down.... done
server stopped
port 9000 HTTP 000
port 8000 HTTP 000
port 8001 HTTP 000
127.0.0.1:55432 - no response
```

curl/pg_isready 非零是预期关闭证据。停止前两次扫描跟踪及待提交文件路径、实际本机 password/secret/token 值及两店 key，不打印值；`Forbidden tracked/candidate paths: 0; secret-content hits: 0`。没有新增 .env、日志、node_modules、数据库文件、报告、真实CSV或凭证。运行输出仅 /tmp；本验证文档和指定五张 TEST 截图为提交的验收证据。backend 相对 e574d8e 无差异，旧截图目录无差异，提交后 git status 干净；未推送。

## 未验证

真实品牌素材、正式无障碍/对比度审计、移动端、Windows/Docker、生产部署/真实域名/HTTPS、真实支付、邮件、真实配送退换货与大规模性能均未验证。B 未做独立生产构建（B浏览器使用dev）；A生产构建及启动和完整套件已实测。当前只有合成手动付款，不宣称支付网关或生产上线可用。

## 审阅者独立复跑（2026-11-17，Asia/Shanghai）

审阅者在 Codex 结束后另行执行（非引用上文）：storefront `test:unit` 22/22、server `test:unit` 38/38、storefront `typecheck` 退出0；`node tools/verify-theme-startup.cjs` 12项负例全部 exit 1 且消息同上；`rg -U -i 'medusa\s+store|powered\s+by|stripe|adyen' src` 0 命中；`npm ls` Stripe/Adyen 为空。按 Postgres → API(200) → A dev(:8000,/us 200) → B dev(:8001,/us 200) 启动后完整 `npx playwright test`：**6 passed (1.6m)**，生成合成订单 #39、#40；两店主题用例 console/page errors 均为 `[]`。curl A 商品页：`<title>TEST Shared Product | TEST Shop A</title>`、`og:site_name=TEST Shop A`。复跑截图未提交（已 `git checkout` 恢复为上文第三轮截图）。复跑未重新执行生产构建。随后停止全部服务：9000/8000/8001 HTTP 000，Postgres no response；backend 相对 e574d8e 无差异。
