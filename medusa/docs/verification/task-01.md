# Task 01 实际验证记录

日期：2026-11-17。分支：feat/medusa-platform。Node 24.22.1 / npm 11.21.1 / PostgreSQL 17.12 / Medusa 2.22.7。

## 初始化与检查（实际执行）

```bash
/usr/lib/postgresql/17/bin/initdb -D /workspace/myfy/pgdata -U myfy --auth-local=trust --auth-host=trust
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata -l /workspace/myfy/postgres.log -o '-p 55432 -h 127.0.0.1 -k /tmp' start
/usr/lib/postgresql/17/bin/createdb -h 127.0.0.1 -p 55432 -U myfy myfy
cd /workspace/myfy/repo/medusa/server
npm run db:migrate
npm run seed
npm run seed
npm run typecheck
npm run dev
```

输出摘要（完整迁移/启动日志未提交）：

```text
waiting for server to start.... done
server started
Search indexes already up-to-date
TEST Shop A publishable key: [REDACTED]
TEST Shop B publishable key: [REDACTED]
TEST MyFY seed complete (existing inventory and admin password preserved)
Finished executing script.
# 第二次 seed 同样成功；typecheck 退出码 0，无诊断
Server is ready on port: 9000 – 2949ms
Admin URL → http://localhost:9000/app
```

第一次 seed 后、第二次 seed 前，把下方相同 SQL 的输出保存为 `/tmp/myfy-counts-before`；第二次后保存为 `/tmp/myfy-counts-after` 并 diff。两次均退出 0。额外的一个默认渠道和 key 由 Medusa 迁移创建，因此全表计数为 3，TEST 店铺和 key 各 2。

## curl 验证：确切命令与输出

以下脚本实际运行；密码、token、key 只保留在本地环境/进程，未写入本记录。`jq` 投影是实际命令的一部分；返回的 JSON 为投影结果。所有 curl 使用 `--fail-with-body`，成功退出；管理后台 HTML 明确记录 HTTP 200。

```bash
set -euo pipefail
cd /workspace/myfy/repo/medusa/server
set -a
source .env
set +a
TOKEN=$(jq -n '{email:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD}' | curl --fail-with-body -sS http://localhost:9000/auth/user/emailpass -H 'Content-Type: application/json' --data-binary @- | jq -er .token)
printf 'Admin login: token received\n'
curl --fail-with-body -sS http://localhost:9000/admin/products -H "Authorization: Bearer $TOKEN" | jq '{count,products:([.products[].title]|sort)}'
SHOP_A_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop A' AND revoked_at IS NULL")
SHOP_B_KEY=$(/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT token FROM api_key WHERE title='TEST Shop B' AND revoked_at IS NULL")
curl --fail-with-body -sS http://localhost:9000/store/products -H "x-publishable-api-key: $SHOP_A_KEY" | jq '{count,products:([.products[].title]|sort)}'
curl --fail-with-body -sS http://localhost:9000/store/products -H "x-publishable-api-key: $SHOP_B_KEY" | jq '{count,products:([.products[].title]|sort)}'
curl --fail-with-body -sS -o /dev/null -w 'Admin HTML: %{http_code}\n' http://localhost:9000/app
/usr/lib/postgresql/17/bin/psql "$DATABASE_URL" -At -c "SELECT 'products', count(*) FROM product UNION ALL SELECT 'variants',count(*) FROM product_variant UNION ALL SELECT 'channels',count(*) FROM sales_channel UNION ALL SELECT 'keys',count(*) FROM api_key UNION ALL SELECT 'regions',count(*) FROM region UNION ALL SELECT 'shipping_options',count(*) FROM shipping_option UNION ALL SELECT 'inventory_levels',count(*) FROM inventory_level UNION ALL SELECT 'users',count(*) FROM \"user\"" > /tmp/myfy-counts-after
diff -u /tmp/myfy-counts-before /tmp/myfy-counts-after
printf 'Repeat seed counts unchanged:\n'
cat /tmp/myfy-counts-after
curl --fail-with-body -sS 'http://localhost:9000/admin/regions?fields=name,currency_code,countries.iso_2,payment_providers.id' -H "Authorization: Bearer $TOKEN" | jq '{regions: [.regions[] | {name,currency_code,countries:[.countries[].iso_2],payment_providers}]}'
curl --fail-with-body -sS 'http://localhost:9000/admin/shipping-options?fields=name,prices.amount,prices.currency_code' -H "Authorization: Bearer $TOKEN" | jq '{shipping_options:[.shipping_options[]|{name,prices}]}'
```

```text
Admin login: token received
{
  "count": 2,
  "products": [
    "TEST Shared Product",
    "TEST Shop A Only"
  ]
}
{
  "count": 2,
  "products": [
    "TEST Shared Product",
    "TEST Shop A Only"
  ]
}
{
  "count": 1,
  "products": [
    "TEST Shared Product"
  ]
}
Admin HTML: 200
Repeat seed counts unchanged:
products|2
variants|4
channels|3
keys|3
regions|2
shipping_options|2
inventory_levels|4
users|1
{
  "regions": [
    {
      "name": "TEST US",
      "currency_code": "usd",
      "countries": [
        "us"
      ],
      "payment_providers": [
        {
          "id": "pp_system_default"
        }
      ]
    },
    {
      "name": "TEST EU",
      "currency_code": "eur",
      "countries": [
        "fr",
        "de"
      ],
      "payment_providers": [
        {
          "id": "pp_system_default"
        }
      ]
    }
  ]
}
{
  "shipping_options": [
    {
      "name": "TEST US flat rate",
      "prices": [
        {
          "amount": 5,
          "currency_code": "usd",
          "id": "price_01M7JT68XJZQ4EWC5GEA8G00K0"
        },
        {
          "amount": 5,
          "currency_code": "usd",
          "id": "price_01M7JT68XJPAWRFMTMWSP1ZSKA"
        }
      ]
    },
    {
      "name": "TEST EU flat rate",
      "prices": [
        {
          "amount": 5,
          "currency_code": "eur",
          "id": "price_01M7JT68Z8KQQK8WT5K1QTE6DV"
        },
        {
          "amount": 5,
          "currency_code": "eur",
          "id": "price_01M7JT68Z9SB4CHBNFXFPMJM9Q"
        }
      ]
    }
  ]
}
```

## 失败与边界

- 初始环境仅有 PostgreSQL 17 客户端，缺少 initdb。apt HTTP/HTTPS 镜像更新失败；使用 curl 下载 Debian 官方 `postgresql-17_17.12-0+deb13u1_amd64.deb`，解包服务端到系统后成功初始化和运行。
- 首次迁移缺少 @swc/core，补充固定版本 1.15.43 后迁移成功。
- 未运行 Docker/Windows（此机器无 Docker），未执行生产 build、浏览器 UI 交互或完整结账。`/app` 200 只验证 HTML 可访问。
- 种子重复执行验证了记录数稳定；不宣称并发执行安全或可修复任意手动数据改动。

## 关闭

```bash
# develop watcher 和实际服务子进程均停止（本次 PID）
kill -TERM 233716
kill -TERM 233741
/usr/lib/postgresql/17/bin/pg_ctl -D /workspace/myfy/pgdata stop -m fast
curl -s -o /dev/null -w 'HTTP after stop: %{http_code}\n' http://localhost:9000/health
/usr/lib/postgresql/17/bin/pg_isready -h 127.0.0.1 -p 55432
```

```text
waiting for server to shut down.... done
server stopped
HTTP after stop: 000
127.0.0.1:55432 - no response
```
