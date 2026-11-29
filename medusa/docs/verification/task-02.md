# Task 02 实际验证记录

日期：2026-11-17（Asia/Shanghai）。分支始终 feat/medusa-platform；Medusa 2.22.7、Node 24.22.1、PostgreSQL 17.12。未推送，未修改 backend，未切换分支。没有新增依赖；package-lock 无需变更。

## 已写代码 / 单元验证

纯解析器、纯计划/metadata 映射、Medusa exec runner、参数适配器、4个合成 CSV、Node test、隔离集成脚本。最终实际执行：

```bash
cd /workspace/myfy/repo/medusa/server
npm run typecheck
npm run test:unit
```

```text
tsc --noEmit: exit 0
 tests 30
 pass 30
 fail 0
 skipped 0
 duration_ms 381.637456
```

覆盖 BOM/UTF8、严格引号/表头、非连续分组与逻辑行号、规格、SKU/跨商品冲突/长度/缺失、非法 handle、金额/数量/重量精度、容量限制、HTML 活动内容去除、Catalog v1 精确签名/说明/续行特例/必填/重量一致性、原值保留、无 fetch/网络导入、幂等与安全更新阻断。不是对所有真实 CSV 的兼容认证。

## 隔离数据库：原始 fixtures 实测

Task 01 的 TEST seed 已存在，初始有效商品2、变体4，无需重跑含 key 输出的 seed。

```bash
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
cd /workspace/myfy/repo/medusa/server
set -a
source .env
set +a
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL" > /tmp/task02-before
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel 'TEST Shop A' --currency usd --report .import-reports/02-dry-valid.json
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL" > /tmp/task02-after-dry
diff -u /tmp/task02-before /tmp/task02-after-dry
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-errors.csv --format shopify --sales-channel 'TEST Shop A' --report .import-reports/02-dry-errors.json
printf 'error_fixture_exit=%s\n' "$?"
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL" > /tmp/task02-after-errors
diff -u /tmp/task02-before /tmp/task02-after-errors
```

```text
server started
products|2
variants|4
valid: rows=7 products=3 variants=6 create=3 update=0 unchanged=0 blocked=0 needs_review=3 committed=0
both diffs: empty (exit 0)
errors: rows=6 products=5 variants=5 create=0 update=0 unchanged=0 blocked=4 needs_review=5 committed=0
row 3 duplicate_sku; row 4 text_limit; row 6 invalid_integer; row 7 invalid_handle
plan: parser_errors, duplicate_sku, sku_too_long, missing_sku
error_fixture_exit=1
```

提交及恢复实际命令（失败如实列出；不是声称首轮即成功）：

```bash
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel 'TEST Shop A' --currency usd --commit --report .import-reports/02-commit.json
# 定位问题时同命令换 report 为 02-debug.json
# 修复结构性默认选项后：
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel 'TEST Shop A' --currency usd --commit --report .import-reports/02-recovery.json
# 定位更新问题时同命令换 report 为 02-debug-update.json
# 修复更新时不重写既有 options 后：
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel 'TEST Shop A' --currency usd --commit --report .import-reports/02-recovery-final.json
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL" > /tmp/task02-before-repeat
npm run import:products -- --file src/import/__fixtures__/synthetic-shopify-valid.csv --format shopify --sales-channel 'TEST Shop A' --currency usd --commit --report .import-reports/02-repeat.json
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products',count(*) FROM product WHERE deleted_at IS NULL UNION ALL SELECT 'variants',count(*) FROM product_variant WHERE deleted_at IS NULL" > /tmp/task02-after-repeat
diff -u /tmp/task02-before-repeat /tmp/task02-after-repeat
npm run import:products -- --file src/import/__fixtures__/synthetic-catalog-valid.csv --format catalog-v1 --sales-channel 'TEST Shop A' --commit --report .import-reports/02-no-currency.json
```

```text
02-commit: committed=1, exit 1; Product options are not provided for: [TEST Single 0].
02-debug: create=2 unchanged=1 committed=0, same error
02-recovery: create=2 update=1 committed=2, exit 1
02-debug-update: Option value Red does not exist for option Color
02-recovery-final: create=0 update=1 unchanged=2 committed=1, exit 0
02-repeat: create=0 update=0 unchanged=3 committed=0, exit 0
diff: empty; products|5 variants|10
02-no-currency: rows=2 products=1 variants=1 create=1 needs_review=1 committed=1, exit 0
```

这些失败发生在开发中，记录证明批次是逐商品 workflow，不能宣称整批原子。单规格补 Medusa 必需默认选项；选项变更现明确预检阻断。最终版本在全新合成集合上的完整创建/更新验证见下节。

实际只读 SQL：

```bash
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT p.handle,p.status,p.metadata->'myfy_import'->>'source_format',p.metadata->'myfy_import'->>'state',s.name FROM product p JOIN product_sales_channel l ON l.product_id=p.id JOIN sales_channel s ON s.id=l.sales_channel_id WHERE p.metadata ? 'myfy_import' ORDER BY p.handle; SELECT v.sku,v.manage_inventory,v.metadata->'myfy_import'->>'raw_qty',v.metadata->'myfy_import'->'raw_prices',count(pr.id) FROM product_variant v LEFT JOIN product_variant_price_set vs ON vs.variant_id=v.id LEFT JOIN price pr ON pr.price_set_id=vs.price_set_id AND pr.deleted_at IS NULL WHERE v.sku='TEST-CATALOG-100' GROUP BY v.id; SELECT count(*) FROM inventory_level WHERE deleted_at IS NULL;"
```

```text
test-catalog-import|draft|catalog-v1|needs_review|TEST Shop A
test-import-shirt|draft|shopify|needs_review|TEST Shop A
test-import-single-0|draft|shopify|needs_review|TEST Shop A
test-import-single-1|draft|shopify|needs_review|TEST Shop A
TEST-CATALOG-100|t|3|[{"amount": "15.50", "currencyRaw": null}]|0
4
```

## 最终版本：可重复集成脚本

实际执行完整 [verify-import.sh](../../server/tools/verify-import.sh)，脚本包含所有精确命令/断言；生成 TEST 后缀新集合，CSV/报告/日志仅在已忽略目录。

```bash
cd /workspace/myfy/repo/medusa/server
bash tools/verify-import.sh
```

```text
All integration assertions passed; summaries:
{"step":"dry","summary":{"rows":7,"products":3,"variants":6,"create":3,"update":0,"unchanged":0,"blocked":0,"needs_review":3,"committed":0}}
{"step":"errors","summary":{"rows":6,"products":5,"variants":5,"create":0,"update":0,"unchanged":0,"blocked":4,"needs_review":5,"committed":0}}
{"step":"commit","summary":{"rows":7,"products":3,"variants":6,"create":3,"update":0,"unchanged":0,"blocked":0,"needs_review":3,"committed":3}}
{"step":"repeat","summary":{"rows":7,"products":3,"variants":6,"create":0,"update":0,"unchanged":3,"blocked":0,"needs_review":3,"committed":0}}
{"step":"no-currency","summary":{"rows":2,"products":1,"variants":1,"create":1,"update":0,"unchanged":0,"blocked":0,"needs_review":1,"committed":1}}
{"step":"update","summary":{"rows":7,"products":3,"variants":6,"create":0,"update":3,"unchanged":0,"blocked":0,"needs_review":3,"committed":3}}
# 开始 / 结束计数
products|6
variants|11
prices|18
stock|4
products|10
variants|18
prices|24
stock|4
Local artifacts: .import-reports/verify-2Zwfi9
```

脚本退出0；有效/错误 dry-run 和重复提交计数 diff 全为空；SQL 的5项断言均 true（draft+metadata、渠道、Catalog v1零价格、原价/数量、六个变体均改为19.95）。prices 总计含 TEST seed 和配送价格；库存层未增加。

## HTTP 实测

在原始4件导入后运行以下命令。首次 curl 碰到 dev watcher 重启而连接失败，待 ready 后原命令成功；无隐藏的身份验证跳过。

```bash
npm run dev > /tmp/task02-server.log 2>&1
# 单独 shell：
set -euo pipefail
set -a
source .env
set +a
TASK02_TOKEN=$(jq -n '{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD}' | curl --fail-with-body -sS http://localhost:9000/auth/user/emailpass -H 'Content-Type: application/json' --data-binary @- | jq -er .token)
printf 'Admin login: token received\n'
curl --fail-with-body -sS 'http://localhost:9000/admin/products?fields=id,handle,status,sales_channels.name,metadata&limit=100' -H "Authorization: Bearer $TASK02_TOKEN" | jq '{imported:[.products[]|select(.metadata.myfy_import)|{handle,status,sales_channels}]} '
TASK02_A=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL")
TASK02_B=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop B' AND revoked_at IS NULL")
for task02_key in "$TASK02_A" "$TASK02_B"; do
curl --fail-with-body -sS 'http://localhost:9000/store/products?limit=100' -H "x-publishable-api-key: $task02_key" | jq '{count,handles:[.products[].handle],imported_count:([.products[]|select(.handle|startswith("test-import-") or startswith("test-catalog-"))]|length)}'
done
```

实际输出（格式压缩，token/key 不输出）：

```text
Server is ready on port: 9000
Admin login: token received
{"imported":[
 {"handle":"test-import-shirt","status":"draft","sales_channels":[{"name":"TEST Shop A","id":"sc_01M7JT68QYZVC8A5KZK22KFVAA"}]},
 {"handle":"test-import-single-0","status":"draft","sales_channels":[{"name":"TEST Shop A","id":"sc_01M7JT68QYZVC8A5KZK22KFVAA"}]},
 {"handle":"test-import-single-1","status":"draft","sales_channels":[{"name":"TEST Shop A","id":"sc_01M7JT68QYZVC8A5KZK22KFVAA"}]},
 {"handle":"test-catalog-import","status":"draft","sales_channels":[{"name":"TEST Shop A","id":"sc_01M7JT68QYZVC8A5KZK22KFVAA"}]}
]}
{"count":2,"handles":["test-shop-a-only","test-shared"],"imported_count":0}
{"count":1,"handles":["test-shared"],"imported_count":0}
```

## 其他修复、未验证和限制

- `medusa exec script --file ...` 最初报 Unknown arguments；简单增加 `--` 又导致 ExecArgs.args 缺失。已用 argv 位置参数封装，并实际执行成功。
- 初次类型检查暴露 seed 的 nullable graph 关系诊断，加入 null 保护，未改变 seed 数据规则。
- 初次 git commit 缺作者配置；后续只在命令上使用既有历史同名 `Codex <codex@localhost>`，未改全局配置。
- 未测试真实 Shopify/Catalog v1 CSV、Windows/Docker、浏览器后台 UI、生产构建/部署、并发/崩溃恢复、完整结账、图片附加后的浏览器请求。未实现库存位置写入或 parse-only CLI。
- 单元验证了跨 handle SKU/已发布阻断与外部 metadata/渠道保留；未逐项在 DB 故意构造这些冲突。更新只支持现有选项结构和值内的组合，不支持选项迁移/删除变体/覆盖外部复杂价格。source status 与 needs_review 不是全平台发布权限防护。
- 无新运行时/dev依赖。报告与真实数据不提交；真实导出文件未读取、未作为 fixture。

## 已关闭与跟踪文件审计

```bash
kill -TERM 244990 245356
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
curl -s -o /dev/null -w 'HTTP after stop: %{http_code}\n' http://localhost:9000/health
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
git ls-files | grep -Ei 'csv|env|report'
git diff bb40d0c -- backend/
```

```text
waiting for server to shut down.... done
server stopped
HTTP after stop: 000
127.0.0.1:55432 - no response
# 跟踪文件匹配：
backend/app/services/catalog_csv.py
backend/app/services/shopify_csv.py
backend/tests/test_catalog_csv.py
backend/tests/test_shopify_csv.py
medusa/server/.env.template
medusa/server/src/import/__fixtures__/synthetic-catalog-errors.csv
medusa/server/src/import/__fixtures__/synthetic-catalog-valid.csv
medusa/server/src/import/__fixtures__/synthetic-shopify-errors.csv
medusa/server/src/import/__fixtures__/synthetic-shopify-valid.csv
# backend diff：空
```

仅既有源码、无真实凭证的 `.env.template` 和4个明显合成 CSV；没有真实 CSV、运行报告、日志或 .env 被跟踪。关闭后的 curl/pg_isready 非零为预期停止证据。
