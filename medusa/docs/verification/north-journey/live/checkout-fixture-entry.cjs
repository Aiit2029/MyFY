const React = require("react")
const { hydrateRoot } = require("react-dom/client")
const Assistant = require("./checkout-fixture-loader.cjs!../../../../storefront/src/modules/layout/components/ai-shopping-assistant/index.tsx").default
window.startOfflineHydration = () => {
  hydrateRoot(document.getElementById("root"), React.createElement(Assistant))
  fetch("/us/products/offline-fixture", { method: "POST", headers: { "next-action": "offline-retrieve-cart" }, body: "[]" }).catch(() => {})
}
