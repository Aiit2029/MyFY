# Task 07 verification

日期：2026-11-17。版本：Next.js 16.3.8、React 19、Playwright 1.65.1、Node 20+。

已写代码：加入 `src/themes` 的 `ShopTheme`、registry、手写校验和两个本地 TEST logo；根布局注入主题 CSS 变量，导航、hero、footer、metadata 使用主题；移除 starter Medusa 文案和 Stripe/Adyen UI。

验证命令与结果：

- `NEXT_PUBLIC_SHOP_THEME=test-shop-a NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=test npm run typecheck`：通过。
- `NEXT_PUBLIC_SHOP_THEME=test-shop-a npm run test:unit`：5/5 通过。
- `NEXT_PUBLIC_SHOP_THEME=test-shop-a NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=test npm run build -- --webpack`：通过；仅有 Next middleware 迁移和 Edge `process.cwd` 警告。
- `NEXT_PUBLIC_SHOP_THEME=does-not-exist node check-env-variables.js`：失败并输出 `Invalid NEXT_PUBLIC_SHOP_THEME: does-not-exist. Expected test-shop-a or test-shop-b.`。

移除依赖：`@stripe/react-stripe-js`、`@stripe/stripe-js`、`@adyen/adyen-web`，以及对应 wrapper、payment button、Adyen data、Stripe payment error。真实浏览器双店 e2e 与截图需在本地 Postgres、server、两实例按 README 启动后运行；本次未启动外部服务。

截图目标：`shop-a-home.png`、`shop-b-home.png`、`shop-a-product.png`、`shop-b-product.png`（目录 `medusa/docs/verification/task-07/`）。未验证：真实品牌素材、超出基础检查的无障碍/对比度、移动端、Windows/Docker、生产部署和真实域名。
