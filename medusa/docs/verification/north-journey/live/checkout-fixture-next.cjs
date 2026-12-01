const React = require("react")
module.exports = function Link(props) { return React.createElement("a", props) }
module.exports.useParams = () => ({ countryCode: "us" })
module.exports.usePathname = () => "/us/products/offline-fixture"
