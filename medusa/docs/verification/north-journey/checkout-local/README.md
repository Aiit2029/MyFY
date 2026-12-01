# Offline checkout component browser verification

Result: `component-browser-flow-passed`, reached Review in installed Chrome. Run `node run.cjs` from this directory. `result.json` records the observed result.

## Exact verification level

This is an interactive browser test of the existing React components, not a running Next application, backend integration, production validation, payment test, or replacement for the 13 static checkout tests. The cart begins with a synthetic nonempty item and a fixture item-summary paragraph; it uses the real cart Summary and totals components, not the full cart-item template.

Unmodified source components rendered and interacted with: cart Summary, Addresses (including shipping fields/country selection/same-as-billing), Shipping, Payment, Review and final PaymentButton. DiscountCode alone is replaced with an empty fixture. Next navigation and server-action boundaries are replaced by explicit in-memory fixtures. Shipping and Alipay session data are synthetic. `pay_url` and `wap_pay_url` are null; no signature or gateway request exists. The final button therefore represents fixture state, not evidence of a usable sandbox cashier.

The test clicks from cart to address, fills fictional values, saves address once, verifies delivery is initially disabled, selects a real component radio, proceeds to payment, selects Alipay and continues to review once. It asserts that the final button is visible but never clicks it. Observed action counts: address 1, shipping 1, simulated session 1, order 0; browser errors 0; network requests 0.

The browser uses `setContent` and an in-memory Webpack bundle. Every network request would be aborted; no loopback service, API, production URL or browser runner is used. This avoids reading `.env`, modifying a production build or calling a payment/AI service. Minimal fixture CSS handles visibility and basic field spacing only; visual fidelity and responsive layout are not verified.

Only this new directory was written. No runtime code, old live-runner locks/results, or project memory was changed. The browser was closed after verification.
