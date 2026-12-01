const originalFetch = global.fetch
global.fetch = (input, options) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url)
  if (url.pathname.startsWith("/store/")) return originalFetch(`${process.env.SYNTHETIC_BACKEND}${url.pathname}${url.search}`, options)
  if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname)) return Promise.reject(new Error("ISOLATED_EXTERNAL_FETCH_BLOCKED"))
  return originalFetch(input, options)
}
const dns = require("node:dns")
const lookup = dns.lookup
dns.lookup = function(hostname, ...args) {
  if (!["127.0.0.1", "localhost", "::1"].includes(hostname)) {
    const callback = args.at(-1)
    if (typeof callback === "function") return callback(new Error("ISOLATED_EXTERNAL_DNS_BLOCKED"))
    throw new Error("ISOLATED_EXTERNAL_DNS_BLOCKED")
  }
  return lookup.call(this, hostname, ...args)
}
const net = require("node:net")
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0]
  const host = typeof options === "object" ? options?.host : typeof args[1] === "string" ? args[1] : undefined
  if (host && !["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error("ISOLATED_EXTERNAL_SOCKET_BLOCKED")
  return connect.apply(this, args)
}
