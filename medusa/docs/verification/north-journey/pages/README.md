# 真实 Next 页面隔离复验

2026-11-30，使用现有 `.next/shop-a` North 生产构建及本机 Chrome，390×844与1440×900。运行：在 medusa 下执行 `node docs/verification/north-journey/pages/run.cjs`。

- 实际到达：首页 → 点击页面中真实商品链接 → Synthetic North Pendant真实商品页；另直接导航真实空购物车与空结账页。
- 两种视口首页/空购物车/空结账HTTP200；商品页通过客户端导航进入，当前记录没有独立document状态码（此前直开测试200）。全部页面0未捕获JS异常，稳定后document.scrollWidth分别390/1440。
- 结账内容明确为 `Your cart is empty`。未加购、未进入地址/配送/付款步骤，不宣称购买全链路通过。
- 选取只读小型合成服务作为停止边界：实现地区、商品、分类、集合和合成SVG；所有非GET返回405。不为完整流程实现仿制购物车状态机、订单或支付服务。
- `isolate.cjs` 在测试进程内将 `/store/` fetch导向随机loopback合成服务，阻断其他外部fetch/DNS/socket；浏览器拦截非127.0.0.1请求。Next也只绑定127.0.0.1随机端口。未连接线上、用户Docker或改系统代理。
- 合成产品仅1种颜色和1张图片；不能替代68图/末尾变体回归，后者见上级目录实际组件证据。合成价格等值且标sale导致 `-0%`，不据此认定生产目录有相同缺陷。
- 外部品牌图片被有意拦截；页面截图不能用于评定真实素材加载。数据和网页有明显Synthetic名称，无地址、账号或凭证。
- 不证明首帧CLS测量、真实Medusa协议完整性或线上发布状态。JS错误记录为pageerror，不等于所有控制台/HTTP错误为零；未实现locales端点会404。

证据：`results.json` 包含实际进入路径、DOM摘要及合成请求路径；`us-*.png`、`product-*.png`、`cart-*.png`、`checkout-*.png`；`server.log`仅测试服务日志且URL脱敏。上级6张组件证据保留。
