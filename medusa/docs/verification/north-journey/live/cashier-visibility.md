# North 支付宝沙箱：一次签名请求实际看到了什么

**已到达显示本次交易信息的支付宝官方沙箱页面；未确认可操作的收银台。** 2026-11-30 11:18:55–11:19:28（新加坡时间），使用已部署的 North 签名组件为一笔 ¥0.01 合成交易生成一次真实 RSA2 沙箱签名，从新加坡出口访问签名网关 1 次。没有从 North 店内结账发起。

| 主文档（不含查询参数） | HTTP |
|---|---:|
| `openapi-sandbox.dl.alipaydev.com/gateway.do` | 302 |
| `unitradeprod-sandbox.dl.alipaydev.com/appAssign.htm` | 302 |
| `excashier-sandbox.dl.alipaydev.com/standard/auth.htm` | 200 |

最终页面同时显示与请求匹配的人民币金额 ¥0.01、测试交易标题、扫码支付提示，也有登录文字。未识别到可见二维码或付款专用控件，未识别到错误页或错误码。因此记录为 `cashier-not-confirmed`；不能据此判定网关故障，也没有验证付款成功。

部分脚本、图片和后台请求被拦截，其中包括 1 个 POST；实际发出的非 GET 请求为 0。不能从这些拦截推定二维码或控件为何未被识别。操作点击 0 次；没有登录、扫码或付款。此次不覆盖店内加购、地址与运费、支付会话、回调或订单完成。

[脱敏原始记录](cashier-visibility-20261130.json) · [购买动线总报告](../../../north-purchase-journey-qa.md)
