# North sandbox checkout: prepared, not executed

Operator must authorize the one attempt before running `node checkout-once.cjs --run-once`.
Running without the flag performs no browser/network activity. The durable `checkout-started.lock` prevents repeat carts after an interrupted attempt; do not remove it automatically.

Entry: fresh Chrome context, North flagship PDP → add one item once → cart → fictional address → shipping → Alipay → Continue to review.
Delivery accepts an already-selected non-TEST shipping method without another write. Otherwise it checks the disabled button and associated explanation, then selects one method. Any displayed TEST shipping option is counted and stops progression. Session URL extraction accepts JSON, Flight text/reference records and escaped HTML payloads, waiting up to 20 seconds without retrying session issuance.
Stop: never click the final order/payment button. Read an already-issued signed sandbox page-pay URL only in memory; navigate by GET to the exact HTTPS sandbox allowlist, then detect cashier or failure and close. No login, Alipay form submissions, payment confirmation, return/verify/notify route, order completion, or manual invoice submission.

Allowlist: `openapi-sandbox.dl.alipaydev.com`, `cashier-sandbox.dl.alipaydev.com`, `unitradeprod-sandbox.dl.alipaydev.com`; sandbox traffic requires exact HTTPS hosts and GET only. An unlisted redirect or form submission is blocked. HTTP errors and downstream error content do not pass; success requires observed cashier content. No screenshots, HTML, response logs, signed links, storage/cookies, personal fields, or identifiers are written. Evidence contains only stage, booleans, allowlisted host, HTTP status, and outcome. Exception messages are deliberately omitted because browser exceptions can contain signed URLs.

Source review: storefront `initiatePaymentSession` calls the SDK payment-session initializer. Provider `initiatePayment` signs page-pay/wap-pay links and writes a `WAIT_BUYER_PAY` trade record, returning `PENDING`; it does not complete a Medusa order. These are real persistent cart/payment-session/trade writes. `placeOrder` calls cart completion, while verify/notify routes can complete verified paid carts; this script avoids all those paths. This is source evidence, not proof of the deployed revision.

Prepared script uses the existing `@playwright/test` and installed Chrome. Initial run may stop on stock, network, sandbox configuration, unlisted cashier redirects, or a changed UI. Such a stop is a recorded incomplete attempt, not permission to create another cart.

Offline verification: `node --test checkout-preflight.test.cjs` exercises both delivery states, TEST option detection, supported synthetic response encodings, and rejection of production/unsigned/wap URLs. These fixtures are synthetic and contain no real signature or session identifier. Syntax check and no-flag dry-run pass; online execution remains pending authorization.
