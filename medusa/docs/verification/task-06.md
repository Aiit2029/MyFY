# Task 06 — 修复与销售分析

日期：2026-11-17（Asia/Shanghai）。起点 `2840222`，始终 `feat/medusa-platform`，不 push、不切分支、不修改 backend。Node 24.22.1、npm 11.21.1、Medusa 2.22.7、Next 16.3.8、React storefront 19.0.5 / admin 18.3.1、Playwright 1.65.1、系统 Chrome 156.0.8078.47、PostgreSQL 17.12。复用已有依赖与锁文件（@medusajs/ui 4.2.14），未安装新包。

## 已写代码

Part A 在 Part B 前独立提交：`0db868b` 订单404；`db02e08` 空CSV SEO保留；`51fff07` checkout robots；`11be078` 导入测试类型修正；`035f386` curl断言。

- 删除 confirmation/loading.tsx，避免 notFound 前 Suspense 发出200；transfer 三页在展示或操作前验证当前可访问订单，未知/无权限统一404。没有放宽 Task 04 的订单归属/receipt-cookie 校验；合法确认页由完整 Task 03/04 验证。订单转让的完整业务流程仍未验收。
- CSV SEO 空白不写对应 key，保留旧 metadata；新商品无 key；非空覆盖。版本1.1.1改变 hash，旧来源首次重导入更新一次后稳定，不把人工 metadata 纳入来源 hash；未重新导入现有草稿。
- 无购物车 checkout 显示正常空购物车提示（200），避免 Next 自动 notFound robots 覆盖；页面显式 noindex,nofollow，有购物车仍正常结账。无前缀路径经现有 rewrite 同样处理。
- 管理员 API、纯聚合/时区/CSV模块、Analytics 管理路由；全部金额按币种独立，日趋势补零、商品/变体双排名、汇总/Top CSV、筛选校验。
- `query.graph` 按 created_at、渠道、币种、status、is_draft_order 筛选，每批500，id排序；软删除由 Medusa 默认查询排除。读取计算 total/item_subtotal/discount/shipping/tax 和 raw 值，20位定点 BigInt 累加，输出时通过十进制字符串转 JSON number，显示才按币种精度格式化。不是把主币单位当分；API 不返回BigInt。
- Framework `dist/http/router.js` 的 `/admin` 默认 `user` bearer/session/api-key 认证；未关闭认证。payment status 根据 2.22.7 `core-flows/dist/order/utils/aggregate-status.js` 的优先级/计数规则实现纯函数（该内部 helper 没有公开 package export），并与原生 Admin API 对账。
- 已检查 order_summary.totals 的 paid_total/refunded_total/current_order_total，以及订单服务交易累计与 payments.refunds/return 结构。当前不实现退款扣除，避免未经验证的退款/订单编辑归因；API和页面明确“Refunds/returns not deducted”。捕获组的订单净额不等于捕获现金。

## 单元测试

```bash
npm --prefix medusa/server run test:unit
npm --prefix medusa/server run typecheck
npm --prefix medusa/storefront run test:unit
npm --prefix medusa/storefront run typecheck
```

包含币种分离、优惠金额、取消/草稿/删除排除、支付分组、上海16:00 UTC日界、纽约春秋DST、零日、Top50截断/排序、CSV引号换行与公式、十进制累加/输出、SEO保留/覆盖/缺省。

## 集成测试（隔离库）

沿用已有库，不清库。按顺序启动；所有日志仅 /tmp，不提交。凭证只从未跟踪 .env/psql读取，未打印，值 `[REDACTED]`。

```bash
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
# medusa/server
env -u PORT npm run dev > /tmp/myfy-task06-medusa.log 2>&1
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:9000/health
# 每个店面独立终端，先 A ready 再 B；medusa/storefront
set -a
source ../server/.env
set +a
export PORT=8000 NEXT_PUBLIC_BASE_URL=http://localhost:8000
export NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000 NEXT_PUBLIC_DEFAULT_REGION=us
export NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL")
npm run dev > /tmp/myfy-task06-shop-a.log 2>&1
# Shop B 同上，PORT=8001 / BASE_URL=http://localhost:8001 / title='TEST Shop B'
# 仓库根目录
node medusa/storefront/tools/verify-seo.mjs
node medusa/storefront/tools/verify-order-seo.mjs
node medusa/server/tools/verify-analytics.mjs --seed
node medusa/server/tools/verify-analytics.mjs
```

`--seed` 成功执行一次：TEST Shop B USD 1单、EUR 1单、USD canceled 1单；手动支付，无真实支付。默认只读比较，不再创建订单。日期固定2026-11-01至30（上海），UTC `[2026-10-31T16:00Z,2026-11-30T16:00Z)`。

独立 SQL 对账从当前版本 order_item.quantity × coalesce(order_item.unit_price, order_line_item.unit_price) 取商品毛额，独立读取 adjustment、order_shipping，order_summary 的 current_order_total 取总额；按币种汇总。此 SQL oracle 限本地零税、无配送优惠、未编辑的 TEST 样本，不声称能替代 Medusa 通用计税/订单编辑计算。原生 Admin orders 另校验 payment_status 数量。

开发失败如实记录：私有 payment helper 子路径 import 被 package exports 拒绝，改为纯函数并与原生 API 验证；12位精度不够改20位 raw值；BigInt直接转Number再除scale出现115.00000000000001，改十进制字符串并新增回归；SQL item.unit_price 可为空，改用line item价格；Admin channel过滤要求数组语法，修正为sales_channel_id[]；watcher重启期间两次连接拒绝，ready后重跑。初次 storefront 类型检查缺少测试凭证存在性检查，补齐后重跑。以上不隐藏为首次全通过。

## 真实浏览器验证

```bash
npm --prefix medusa/storefront run e2e
# 完整套件结束后
git checkout -- medusa/docs/verification/task-03/ medusa/docs/verification/task-04/ medusa/docs/verification/task-05/
```

系统 Chrome、单worker、trace/video关闭。Analytics 通过实际后台登录、点击侧栏、筛选全店/Shop A/EUR，逐币种逐指标比较UI与该请求API响应。截图仅TEST数据：

- [analytics-all-shops.png](task-06/analytics-all-shops.png)
- [analytics-shop-a.png](task-06/analytics-shop-a.png)


## 独立复跑（审查方，同一隔离栈）

Codex 提交 `20201eb` 后，审查方重新启动 Postgres → Medusa → Shop A :8000 → Shop B :8001，实际执行：

```text
server: typecheck 0；test:unit pass 38 / fail 0
storefront: typecheck 0；test:unit pass 5 / fail 0
node medusa/storefront/tools/verify-order-seo.mjs:
curl /order/order_x/transfer/test/decline -> 404
curl /checkout without cart -> 200; robots=noindex, nofollow
curl /checkout with TEST cart -> 200; robots=noindex, nofollow
curl /us/checkout without cart -> 200; robots=noindex, nofollow
curl /us/checkout with TEST cart -> 200; robots=noindex, nofollow
node medusa/server/tools/verify-analytics.mjs（只读，不加 --seed）:
All shops | eur | orders=1 units=1 gross=23 discount=0 shipping=5 total=28 | API=SQL
All shops | usd | orders=29 units=29 gross=725 discount=27.5 shipping=145 total=842.5 | API=SQL
TEST Shop A | usd | orders=28 units=28 gross=700 discount=27.5 shipping=140 total=812.5 | API=SQL
TEST Shop B | eur | orders=1 units=1 gross=23 discount=0 shipping=5 total=28 | API=SQL
TEST Shop B | usd | orders=1 units=1 gross=25 discount=0 shipping=5 total=30 | API=SQL
Anonymous 401; invalid timezone/channel 400; Admin payment statuses and CSV headers OK
npm run e2e（系统 Chrome）: 4 passed (2.2m)（Task 03–06 全部通过；之后恢复 task-03/04/05 截图）
```

审查方另写了一条独立 SQL（直接读 `order` / `order_item` / `order_line_item`，窗口为上海时间 2026-11-01 至 2026-11-30）：TEST Shop A usd pending 28；TEST Shop B eur pending 1、usd pending 1、usd canceled 1；不含取消单合计 usd 29 单 / 29 件 / 商品额 725，eur 1 单 / 1 件 / 23，与 API 一致，取消单确实被排除。curl 核对 `/us/order/order_x/confirmed`、`/order/order_x/confirmed`、`/us/order/order_x/transfer/abc` 均返回 **404**。

task-06 两张截图替换为本次复跑结果（分析测试先于本轮新下的订单执行，仍为 Shop A 28 单、$812.50、AOV $29.02，captured 17 单 $510.00 / authorized 11 单 $302.50）。本轮 e2e 又新增合成订单 #32、#33。之后停止全部服务：端口 9000/8000/8001 HTTP 000，Postgres no response。

## 未验证

生产规模/大数据性能、真实订单、真实汇率或跨币换算、退款/退货扣除（未实现）、订单编辑后的完整对账、配送优惠/税款集成、并发写入时的一致快照、Windows/Docker、生产构建/部署、上海及纽约以外时区（纽约仅单元测试）、订单转让完整流程。数据读取按批次，但总内存随匹配订单/商品增加；日期限制不是订单数限制。截图不证明生产可用性。

## Part A HTTP 实测与检查输出

`verify-order-seo.mjs` 内实际通过 execFileSync 执行 curl（普通 Mozilla UA），创建一个合成购物车但不下单；不输出 key/cookie：

```text
curl /us/order/order_x/confirmed -> 404
curl /us/order/order_x/transfer/test -> 404
curl /us/order/order_x/transfer/test/accept -> 404
curl /us/order/order_x/transfer/test/decline -> 404
curl /order/order_x/confirmed -> 404
curl /order/order_x/transfer/test -> 404
curl /order/order_x/transfer/test/accept -> 404
curl /order/order_x/transfer/test/decline -> 404
curl /checkout without cart -> 200; robots=noindex, nofollow
curl /checkout with TEST cart -> 200; robots=noindex, nofollow
curl /us/checkout without cart -> 200; robots=noindex, nofollow
curl /us/checkout with TEST cart -> 200; robots=noindex, nofollow
```

两店原有 verify-seo.mjs 全部通过：Shop A sitemap 5 URL、Shop B 3 URL、渠道隔离、301/canonical/JSON-LD、robots与真实404。server 单元 **38 pass / 0 fail**；storefront 单元 **5 pass / 0 fail**；两侧 typecheck 退出0。

首次全套浏览器是3通过、1失败：修改服务文件触发watcher重启，Task04地址提交返回fetch failed并超时。稳定后完整套件 **4 passed (2.0m)**。截图复核发现初始请求可能覆盖编辑后的日期，修复请求序号/初始化值，新增明确日期断言后再次完整回归。保留NO_COLOR/FORCE_COLOR警告；店面仍有原starter的Stripe.js加载失败浏览器日志（手动支付成功），不声称零告警或已移除全部第三方脚本。

## 最终回归与对账

最后完整套件（日期筛选增加精确断言后）：

```text
✓ admin analytics matches API for all shops and Shop A (2.1s)
TEST order #30: items 25, discount 2.5, shipping 5, total 27.5; A owns, B/anonymous denied
✓ native promotions, admin search and customer order ownership (24.0s)
✓ per-shop sitemap, product SEO and checkout noindex (1.2m)
Created synthetic order: order_01M7K9YZ6VETV156WR2D4B4M40; shipping $5.00; provider pp_system_default
Admin capture confirmed in real UI for order_01M7K9YZ6VETV156WR2D4B4M40
✓ published channel isolation, guest manual checkout, admin capture (13.0s)
4 passed (1.9m)
```

最终两张截图已查看，只含TEST数据、无凭证。Analytics 在完整套件中先运行，因此截图 Shop A 是26单 / 755.00 USD；随后 Task04/03 又生成2单，最终只读对账为28单 / 812.50 USD。不是截图与同次API不匹配：浏览器对每个截图请求的全部汇总指标逐一断言。

最终 `node medusa/server/tools/verify-analytics.mjs` 输出（API和SQL下列每项精确一致，税额均0，未跨币汇总）：

| 范围 | 币种 | 订单数 | 件数 | 商品毛额 | 优惠 | 运费 | 订单净额 | 对账 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| All shops | EUR | 1 | 1 | 23 | 0 | 5 | 28 | API=SQL |
| All shops | USD | 29 | 29 | 725 | 27.5 | 145 | 842.5 | API=SQL |
| TEST Shop A | USD | 28 | 28 | 700 | 27.5 | 140 | 812.5 | API=SQL |
| TEST Shop B | EUR | 1 | 1 | 23 | 0 | 5 | 28 | API=SQL |
| TEST Shop B | USD | 1 | 1 | 25 | 0 | 5 | 30 | API=SQL |

```text
Anonymous 401; invalid timezone/channel 400; Admin payment statuses and CSV headers OK
```

全程从已有23单增加到31单（含1取消单），无清库：setup 3单，第一次失败套件的Task03 1单，两次完整通过套件各2单。合成客户/购物车保留；既有库存没有重置。

## 停止与最终审计

已按本次启动的根PID追踪子进程并逐PID发送SIGTERM（非broad pkill）。实际PID：

```text
310865,310876,310877,311215,311228,311229,311236,311249,
312092,312105,312106,312116,312129,319859,320233
```

```bash
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
for port in 9000 8000 8001; do curl --max-time 3 -s -o /dev/null -w "port $port HTTP %{http_code}\n" "http://localhost:$port/health"; done
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
git diff --check
git diff 2840222 -- backend/
git status --short
```

```text
waiting for server to shut down.... done
server stopped
port 9000 HTTP 000
port 8000 HTTP 000
port 8001 HTTP 000
127.0.0.1:55432 - no response
Tracked forbidden paths: 0; secret-content hits: 0
```

curl/pg_isready非零是预期关闭证据。浏览器随runner关闭；旧截图已恢复。扫描跟踪路径与本机ADMIN_PASSWORD/JWT_SECRET/COOKIE_SECRET/两店实际key，未命中；env模板无秘密，CSV只有既有synthetic fixtures。提交后git status为空，backend差异为空；未push。
