# Task 04 — 优惠码与订单查询

日期：2026-11-17（Asia/Shanghai）。分支 `feat/medusa-platform`，起点 `70d0cde`。Medusa **2.22.7**、Node **24.22.1**、npm **11.21.1**、PostgreSQL **17.12**、Next **16.3.8**、React **19.0.5**、Playwright **1.65.1**、系统 Chrome **156.0.8078.47**。复用本机 127.0.0.1:55432 隔离库；不清库，保留既有 #1–#4、Task 02 草稿，以及本轮创建的 TEST carts/customers/orders。未推送、未切分支、未修改 backend。

## 已写代码

- `server/src/scripts/seed-promotions.ts` / `npm run seed:promotions`：按 code 查重，串行补建；已有配置不覆盖。`createPromotionsWorkflow` 创建 active / standard / 非自动促销，items + across，currency usd。TEST10 / TESTSHOPA 为 10%，TEST5OFF50 固定 5。未增加依赖或自定义计算引擎。
- 满额条件是原生 **item_subtotal gte 50**，不含运费，不使用扣完折扣后的 total。Shop A 用原生 **sales_channel_id eq**，不需要退化为商品限定规则。
- 店面共用的 cart/checkout 促销 action 检查返回的 applied promotions。未应用时显式返回错误，客户端显示；未知码/网络失败显示通用重试提示，避免返回原始响应/凭证。移除失败也显示消息。预期错误不依赖生产 Server Action 异常文本。
- 原生后台订单搜索/渠道筛选满足要求，**没有后台自定义 route/widget**。
- `server/src/api/middlewares.ts` 补真实归属缺口：Medusa 原生 `/store/orders/:id` 默认不鉴权，把不透明 ID 当访问凭证；starter 账户详情直接调用该接口，单独隐藏列表不足以阻止 B 读 A。现在注册客户订单要求已认证 actor_id == customer_id；B/匿名（即使提供正确邮箱）统一 404。账户及成功页订单 fetch 改为 no-store，服务端成功响应 private/no-store。
- Guest 成功页仅允许非注册客户订单 + 不透明 order ID + **精确邮箱**。结账时保存 1 小时 HttpOnly / SameSite=Lax receipt cookie；生产 HTTPS 时 Secure。邮箱从服务端 cookie 经 header 传递，不放 URL/客户端 JS。登录其他客户时不能用 receipt 覆盖归属检查。
- **未实现短订单号 + 邮箱的 guest 公开查询入口**。顺序 display_id 易枚举、邮箱不是身份验证；本机没有生产共享限流/邮件验证基础，添加公开表单会扩大攻击面。既有成功页双因素校验不等于长期查询功能。当前没有生产限流；上线前需可信代理/IP 策略、共享限流、审计、邮件或签名访问凭证。没有声称固定时间实现；不存在/错误条件仅返回相同 404 消息。

### 原生规则源码依据（实际读取 node_modules，版本 2.22.7）

以下路径均相对 `medusa/server/node_modules/`，不修改/提交依赖源码：

- `@medusajs/promotion/dist/utils/validations/promotion-rule.js`：`validatePromotionRuleAttributes` 校验 operator；`areRulesValidForContext` 从 context 按 attribute 取值；`evaluateRuleValueCondition` 原生支持 eq / gte（MathBN 数值比较）。不是猜测后台 UI 的下拉属性。
- `@medusajs/core-flows/dist/cart/utils/fields.js`：`cartFieldsForRefreshSteps` 包含 `item_subtotal`、`sales_channel_id`。
- `@medusajs/core-flows/dist/cart/workflows/refresh-cart-promotion-adjustments.js` 与 `cart/steps/get-actions-to-compute-from-promotions.js`：把 cart 作为 computeActionContext 交给 Promotion service.computeActions，再以实际产生的调整更新 applied codes。
- `@medusajs/medusa/dist/api/store/orders/[id]/route.js`：明确注释默认 unauthenticated / order ID 为访问凭证；这是本次需要修复的账户详情权限缺口。
- `@medusajs/dashboard/src/hooks/table/filters/use-order-table-filters.tsx` 提供 sales_channel_id；订单表格原生 Search 使用 q。最终验证通过真实 UI 输入/点击，不通过修改 URL 冒充 UI 筛选。

## 单元测试

未新增重复原生折扣计算的单元测试；本次测试主力是真 Store API 和浏览器。既有导入单元回归：

```bash
npm --prefix medusa/server run typecheck
npm --prefix medusa/server run test:unit
npm --prefix medusa/storefront run typecheck
```

```text
tsc --noEmit (server): exit 0
tests 30 / pass 30 / fail 0 / skipped 0
tsc --noEmit (storefront): exit 0
```

## 集成测试（隔离库）

启动数据库后，两次 seed：

```text
TEST10: created
TEST5OFF50: created
TESTSHOPA: created
# 第二次
TEST10: exists (preserved)
TEST5OFF50: exists (preserved)
TESTSHOPA: exists (preserved)
```

HTTP 服务启动后执行 `node medusa/server/tools/verify-promotions.mjs`，全部断言通过：

```text
A TEST10: items=25, discount=2.5, total=22.5; HTTP 200 applied
A TEST5OFF50: items=25, discount=0, total=25; HTTP 200 no effect
A TEST5OFF50: items=50, discount=5, total=45; HTTP 200 applied
A TESTSHOPA: items=25, discount=2.5, total=22.5; HTTP 200 applied
B TESTSHOPA: items=25, discount=0, total=25; HTTP 200 no effect
A TESTBOGUS: HTTP 400 rejected
```

脚本从本机 .env/psql 读取 key，限制 DB host=127.0.0.1 / port=55432，不打印 key 或完整响应。通过 Store API 创建新 cart，精确断言折扣/总额和 promotion 是否真正关联。Shop A 专属与 Shop B 共享商品的 TEST Large 均 $25；不依赖已有订单数。

浏览器测试 setup 通过 Store Auth/Customer API 注册两个每次唯一的 `test-customer-a-<runid>@example.com` / `test-customer-b-<runid>@example.com`；密码 crypto.randomBytes 运行时生成，不写文件/输出。API 同步验证 A 的订单 totals=27.5/discount=2.5，B 与匿名 404，B 列表空；匿名/B 即使附正确邮箱仍 404。Task 03 增加 guest 成功页 API 校验：正确 ID+邮箱 200、错误邮箱/错误 ID/缺邮箱均 404 + `{"message":"Order not found"}`。

## 真实浏览器验证

系统 Chrome，headless，1440×1100，1 worker，trace/video/自动失败截图关闭。不是 mock/截图拼图。只对合成页面显式截图，登录输入没有截图。

- A 登录、选 TEST Large $25；购物车 TESTBOGUS 可见错误；TEST5OFF50 在 $25 无折扣且可见不适用提示；TEST10 减 $2.50、总额 $22.50。
- B 店共享商品 $25，TESTSHOPA 无折扣且可见错误。
- Checkout 再移除并重新输入 TEST10，配送 TEST US flat rate $5，手动 pp_system_default，税为 0，订单最终 **$27.50**。后台同一订单展开 Discount Total 显示 `(TEST10)` / **$2.50** / Total After Discount **$27.50**。本次折扣订单保持 Authorized，Task 03 的 guest 订单另经 UI 捕获。
- A `/us/account/orders` 显示订单，点击详情有本人的联系信息。B 登录后列表没有 A 订单，直接访问 A 的 detail URL 显示 Page not found，且没有 A 邮箱/地址。
- 后台 `/app/orders` Search 分别输入 display_id 数字与精确邮箱，UI 发出 q 请求、真实响应包含该订单；邮箱结果 count=1。原生 q 是跨字段模糊搜索，不是精确订单号过滤：最终搜索 14 同时返回 #14 与邮箱含 14 的 #10，需按订单号列确认目标；没有声称结果唯一。Add filter → Sales Channel → TEST Shop A，核对响应及表格，再切 B 确认 A 订单消失。注册客户列显示 TEST Customer 姓名，不能用邮箱文本断言表格行。
- Task 03 同时通过：两店商品/同浏览器购物车隔离、guest 无折扣结账、手动支付及后台 Capture。

最终结果、截图与停止审计见下文。

### 实际命令

```bash
cd /workspace/myfy/repo
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
npm --prefix medusa/server run typecheck
npm --prefix medusa/server run seed:promotions
npm --prefix medusa/server run seed:promotions
# 独立进程，medusa/server/：显式 PORT 避免继承环境中 8001
PORT=9000 npm run dev > /tmp/myfy-task04-medusa.log 2>&1
# 服务 ready 后，仓库根目录
node medusa/server/tools/verify-promotions.mjs
# Shop A 进程，medusa/storefront/
set -a
source ../server/.env
set +a
export PORT=8000 NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 NEXT_PUBLIC_DEFAULT_REGION=us NEXT_PUBLIC_BASE_URL=http://localhost:8000
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL")
npm run dev > /tmp/myfy-task04-shop-a.log 2>&1
# Shop B 进程，medusa/storefront/；A ready 后再启动
set -a
source ../server/.env
set +a
export PORT=8001 NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 NEXT_PUBLIC_DEFAULT_REGION=us NEXT_PUBLIC_BASE_URL=http://localhost:8001
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop B' AND revoked_at IS NULL")
npm run dev > /tmp/myfy-task04-shop-b.log 2>&1
# 验收进程，仓库根目录
npm --prefix medusa/server run test:unit > /tmp/myfy-task04-unit.log 2>&1
npm --prefix medusa/storefront run typecheck
npm --prefix medusa/storefront run e2e > /tmp/myfy-task04-e2e-final.log 2>&1
```

key/token/password 均为 `[REDACTED]`，真实值没有输出/提交。完整运行日志在 /tmp 不提交。未运行生产 build（Task 03 曾构建成功，本任务只 typecheck + dev 集成）；没有并行重型构建。

### 开发中的失败与修正

- 环境继承 PORT=8001，初次 Medusa 误在 8001 启动；按本次 PID 停止后显式 PORT=9000。编辑 server 文件时 watcher 重启，几次过早调用返回 ECONNREFUSED；ready 后重跑成功。
- 初始 B 商品 handle 误写 test-shared-product，修正为已有 test-shared；未知码实际 400，修正集成断言，不把它当 200。
- 新测试文件一次从错误工作目录写入失败，该次只跑 Task 03，1 passed (38.8s)，不算 Task 04 通过。
- 新 UI 测试迭代：详情邮箱出现两处导致 strict locator 错误；后台优惠码默认折叠需点击 Discount Total；注册客户表格显示姓名而非邮箱。逐一使用正确 test id/展开行为/订单号行定位修正。
- 首次两个测试通过为 `2 passed (42.6s)`，折扣订单 #12；复核发现渠道截图可能仍显示前一邮箱查询的结果，增加等待真实搜索/筛选响应、验证 q 清空与所有返回渠道，并补 B 筛选排除断言后再跑最终全套。没有用重试掩盖失败（retries=0）。


## 独立复跑（审查方，同一隔离栈）

Codex 提交 `33d7293` 后，审查方重新启动 Postgres → Medusa → Shop A :8000 → Shop B :8001，实际执行并通过：

```text
server: npm run typecheck → 0；npm run test:unit → pass 30 / fail 0
npm run seed:promotions（再次）→ TEST10 / TEST5OFF50 / TESTSHOPA: exists (preserved)
node tools/verify-promotions.mjs:
A TEST10: items=25, discount=2.5, total=22.5; HTTP 200 applied
A TEST5OFF50: items=25, discount=0, total=25; HTTP 200 no effect
A TEST5OFF50: items=50, discount=5, total=45; HTTP 200 applied
A TESTSHOPA: items=25, discount=2.5, total=22.5; HTTP 200 applied
B TESTSHOPA: items=25, discount=0, total=25; HTTP 200 no effect
A TESTBOGUS: HTTP 400 rejected
storefront: npm run typecheck → 0；npm run e2e（系统 Chrome）:
TEST order #16: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
✓ native promotions, admin search and customer order ownership (49.0s)
✓ published channel isolation, guest manual checkout, admin capture (13.4s)
2 passed (1.1m)
```

task-04 截图已替换为本次复跑结果（折扣订单 **#16**，后台 Discount Total `Item (TEST10)` $2.50、Total After Discount $27.50，Authorized 未捕获）。Task 03 截图恢复为原提交版本。本次又新增合成订单 #16、#17。注意：库中目前没有 Shop B 订单，渠道筛选截图只能展示 A 筛选结果；B 筛选为空由测试断言覆盖。之后停止全部服务：端口 9000/8000/8001 HTTP 000，Postgres no response。

## 未验证

Windows/Docker、生产 build/运行/部署、真实数据/CSV、真实支付/Stripe、税务服务、邮件、促销叠加边界、并发 seed/结账/促销、生产限流、EU、移动端、退款/退货/订单转让与取消。seed 仅串行按 code 幂等，不修复任意已存在设置；没有金额/限额全组合认证。账户测试针对客户归属，不宣称 Sales Channel 是安全多租户隔离。

## 最终实测输出与截图

最终 typecheck 退出 0；添加响应等待时曾因旧 TypeScript target 不支持 iterator spread 报 TS2802，改为 Array.from 后通过。最终完整执行（无跳过/重试）：

```text
Running 2 tests using 1 worker
TEST order #14: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
✓ native promotions, admin search and customer order ownership (24.2s)
Created synthetic order: order_01M7K7AZZ1VB5WZQ69G46ZTY42; shipping $5.00; provider pp_system_default
Admin capture confirmed in real UI for order_01M7K7AZZ1VB5WZQ69G46ZTY42
✓ published channel isolation, guest manual checkout, admin capture (12.1s)
2 passed (37.0s)
```

保留 NO_COLOR/FORCE_COLOR 的环境 warning，不声称零警告。最终账户详情截图左侧有 Next 开发 issue 指示：日志记录账户页 transfer 输入的 `style=caret-color:transparent` hydration mismatch，发生在截图附近（Playwright 默认隐藏 caret），业务页面/归属断言仍通过；未将该开发环境告警说成已修复，生产行为未验证。本轮开发/验收创建 #5–#15 的合成订单；最终 Task 04 为 #14，Task 03 为 #15。Task 03 历史截图恢复为原提交版本，避免覆盖其 #4 验收记录；Task 04 下列 12 张来自最终套件，均经截图复核，不含密码、key/token 或登录输入：

- [discount-applied.png](task-04/discount-applied.png)
- [discount-invalid.png](task-04/discount-invalid.png)
- [discount-ineligible.png](task-04/discount-ineligible.png)
- [discount-shopb-rejected.png](task-04/discount-shopb-rejected.png)
- [admin-order-discount.png](task-04/admin-order-discount.png)
- [admin-search-number.png](task-04/admin-search-number.png)
- [admin-search-email.png](task-04/admin-search-email.png)
- [admin-filter-channel.png](task-04/admin-filter-channel.png)
- [customer-a-orders.png](task-04/customer-a-orders.png)
- [customer-a-order-detail.png](task-04/customer-a-order-detail.png)
- [customer-b-orders.png](task-04/customer-b-orders.png)
- [customer-b-forbidden.png](task-04/customer-b-forbidden.png)

Guest 短订单号查询未实现，故无对应截图；既有成功页路径由 Task 03 浏览器回归和 ID/邮箱正反 API 测试覆盖。

## 已停止与提交审计

仅终止本次服务 PID，无 broad pkill。初次错误端口启动的 Medusa PID 273434 / 273647 已先停止；最终关闭：

```bash
kill -TERM 274842 274857 274989 275002
kill -TERM 273863 275159
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
for port in 9000 8000 8001; do curl -s -o /dev/null -w "port $port HTTP %{http_code}\n" "http://localhost:$port/health"; done
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
git diff --check
git diff 70d0cde -- backend/
git status --short
```

```text
waiting for server to shut down.... done
server stopped
port 9000 HTTP 000
port 8000 HTTP 000
port 8001 HTTP 000
127.0.0.1:55432 - no response
```

curl/pg_isready 非零退出是预期关闭证据。Playwright finally 关闭全部 contexts，runner 退出后浏览器关闭。按 PID 复查本次服务进程均已退出。提交前检查 git diff --check、backend diff 均为空；跟踪/暂存文件检查无 .env/.env.local、node_modules、pgdata、日志、报告、私钥、真实 CSV。用未跟踪 .env/.env.local 的敏感值及长 pk_/sk_ 模式检查 tracked 内容，命中为 0，只输出计数，不打印值。保留的 env 为无凭证模板，CSV 仅既有 synthetic fixtures；最终提交后 git status clean。
