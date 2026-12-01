# North 结账后台只读证据

时间：2026-11-30 10:40:46–10:41:02 Asia/Singapore（UTC+8）。本次通过已核对的项目SSH连接，仅对生产PostgreSQL执行 `BEGIN READ ONLY` / `ROLLBACK` 查询，并在实际medusa-server容器内输出非敏感配置派生布尔值。未建购物车、改数量/地址、创建支付会话、签发网关链接、提交订单、调用模型或写数据库。未读取买家字段、支付data/context、凭证、签名、完整环境或连接串。只新增本文件。

## 旗舰配送配置

精确产品handle：`danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room`，来自本目录 `baseline.json` 的实际旗舰链接。查询沿 `product → product_shipping_profile → shipping_profile → shipping_option → service_zone → geo_zone`，仅采用未软删除的关联和记录，`geo_zone.country_code='us'`。

- shipping profile：`Default Shipping Profile`，类型 `default`。
- US service zone：后台名称 `TEST US`；geo类型 `country`，country为 `us`。这是后台区域名称，不是发现买家界面重新出现旧测试运费。
- 两个现存选项均为 `flat`，provider `manual_manual`；规则均为 `enabled_in_store eq true`、`is_return eq false`。

| 启用的选项 | USD金额 | 现存价格规则 |
|---|---:|---|
| Free Standard Insured Shipping (USD) | 0 | 两条价格记录：一条无price_rule，一条限定当前US region；min/max quantity均null |
| UPS / DHL Priority Express (USD) | 20 | 两条价格记录：一条无price_rule，一条限定当前US region；min/max quantity均null |

以上查询结果没有第三个 `$5` 测试配送选项。两条同额价格记录是每个选项的不同规则记录，不代表买家会看到两个同名选项。US region在后台亦名为 `TEST US`、币种 `usd`，匹配选项价格规则的region ID；本报告不存内部标识值。

这两项返回的shipping_option_rule与price_rule中没有购物车金额 `$50` 门槛，也没有偏远地区邮编/省级附加费规则。因此仅这组后台数据不能证明 `$50` 上下运费分流或偏远地区额外收费已落实；是否另有应用层规则未在本次验证。不能把政策宣传条件自动当作实际报价条件。

## 区域支付供应商与沙箱开关

US region的未删除供应商关联：

| provider | is_enabled |
|---|---|
| pp_alipay-sandbox_alipay-sandbox | true |
| pp_system_default | true |

10:41:02.224，实际medusa-server容器按现有 `medusa-config.ts` 的条件输出：

| 派生配置 | 实测 |
|---|---|
| ALIPAY_ENABLED不是false | true |
| ALIPAY_ENV按配置解析 | sandbox |
| ALIPAY_DEMO_SIMULATOR不是false | true |
| 配置gateway hostname是否为openapi-sandbox.dl.alipaydev.com | true |

这里只读取这些开关值并输出白名单布尔/枚举；没有读/输出APPID、私钥、公钥、webhook secret或任何完整URL。`demo_simulator_fallback_enabled=true`只说明fallback开关允许，不证明当前会话实际选择了模拟器；实际签名配置可用性、发起支付后的模式及沙箱收银台可达性均未测试。供应商名称含sandbox和开关为sandbox，也不等同已完成网关支付实测。

## 三个窄时间窗的新增记录聚合

10:40:46.527执行，以各表 `created_at >= start AND created_at < end` 聚合 `cart`、`cart_line_item`、`payment_session`、`order`；不筛选deleted_at，所以当前仍存在的软删除记录也计入。不读取任何记录ID、客户信息、地址、邮箱、会话内容或订单内容。计数是整个项目数据库在窗口内的现存记录，不归因到本次测试或某个买家。

| 时间窗 UTC+8（右端不含） | cart | cart_line_item | payment_session | order |
|---|---:|---:|---:|---:|
| 06:07:59–06:08:40 | 0 | 0 | 0 | 0 |
| 06:12:46–06:13:10 | 0 | 0 | 0 | 0 |
| 10:33:40–10:35:00 | 0 | 0 | 0 | 0 |

窗口对应本目录已有JSON的startedAt：`checkout-result.json` 06:07:59.329；`checkout-resume-result.json` 06:12:46.856；`checkout-final-resume-result.json` 10:33:48.807。均落在请求指定窗口内。本次沿用指定始末，没有扩大读取范围。JSON没有完整结束时间，因此不将这些窗口断言为覆盖全部潜在异步请求。

零计数证明查询时这三个窗口内没有仍留存在相应表中的新增行，不证明历史绝无写入/回滚/硬删除，也不覆盖窗口外活动。任何非零也不能自动归因到我们的测试。既有最后一次JSON记录停在verify-hydration，1条product-action POST被拦截；这是浏览器记录，与数据库聚合互相补充，不能扩展成完成结账。

## 验收界限

**后台设置≠买家配送报价/网关实测。** 本次证据可确认旗舰关联的US配送选项及费率记录、区域支付供应商启用状态、沙箱配置和窄窗口聚合计数；不能确认真实有货购物车的配送报价、运费门槛、支付初始化、签名合法性、浏览器离站后收银台正常渲染或付款成功。
