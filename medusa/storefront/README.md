# MyFY storefront

Based on the official MIT-licensed Medusa DTC starter, extracted from
`apps/storefront` at commit `44f2979627d8b9dac3336ee039a99a433f4c3123`
(https://github.com/medusajs/dtc-starter). No submodule. See LICENSE.

MyFY changes: TEST catalog without collections, US default, manual-only payment
selection, disabled SDK debug logging, separate dev caches by port, exact direct
dependency pins, and real-browser acceptance. Stripe/Adyen starter components
remain unused; no gateway credentials are configured.

Setup and limitations: [platform README](../README.md).
