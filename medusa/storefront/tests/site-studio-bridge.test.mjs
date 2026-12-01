import assert from "node:assert/strict"
import test from "node:test"
import { fixture } from "./site-studio-harness.mjs"

const bridge = () => import("../src/modules/site-studio/bridge.ts")
const origin = "https://admin.example.test"
function frame() {
  const listeners = new Map(), sent = [], state = []
  const parent = { postMessage(payload, target) { sent.push([payload, target, listeners.has("message")]) } }
  const win = { parent, addEventListener: (type, listener) => listeners.set(type, listener), removeEventListener: (type, listener) => { if (listeners.get(type) === listener) listeners.delete(type) } }
  return { win, parent, sent, state, deliver: event => listeners.get("message")?.(event) }
}

test("configured origins must be explicit HTTPS or loopback HTTP, never a path, pattern or credentials", async () => {
  const { trustedOrigin, hasStudioReferrer } = await bridge()
  for (const value of [undefined, "", "*", "https://*.example.test", `${origin}/admin`, `${origin}?next=x`, `${origin}#a`, "http://admin.example.test", "https://u:p@admin.example.test", "https://bad.test;x", "https://bad.test,next.test", "javascript:admin", "null"]) assert.equal(trustedOrigin(value), null)
  for (const value of [origin, "http://localhost:9000", "http://127.0.0.1:9010", "http://[::1]:8000"]) assert.equal(trustedOrigin(`${value}/`), value)
  assert.equal(hasStudioReferrer(`${origin}/app/studio`, origin), true)
  for (const ref of [null, "", "https://admin.example.test.evil.test/", `blob:${origin}/123`, "https://u@admin.example.test/"]) assert.equal(hasStudioReferrer(ref, origin), false)
})

test("the child sends only ready to its verified direct parent; top-level or untrusted embeds cannot start", async () => {
  const { connectPreview } = await bridge()
  for (const [configured, referrer, top] of [[null, origin, false], [origin, "https://wrong.test", false], [origin, origin, true]]) {
    const { win, sent, state } = frame()
    if (top) win.parent = win
    connectPreview(win, referrer, configured, "north", null, value => state.push(value))
    assert.equal(sent.length, 0); assert.equal(state.at(-1)?.kind, "forbidden")
  }
  const { win, sent, state } = frame()
  connectPreview(win, `${origin}/app`, origin, "north", null, value => state.push(value))
  assert.deepEqual(sent, [[{ type: "myfy.studio.ready", site: "north" }, origin, true]])
})

test("only a validated exact-origin, same-parent, same-site message can change the read-only view; disposal removes access", async () => {
  const { connectPreview } = await bridge()
  const { win, parent, state, deliver } = frame()
  const stop = connectPreview(win, origin, origin, "north", null, value => state.push(value))
  const data = { type: "myfy.studio.design", site: "north", locale: "de", design: fixture() }
  for (const event of [{ source: {}, origin, data }, { source: parent, origin: "https://wrong.test", data }, { source: parent, origin, data: { ...data, site: "craft" } }]) deliver(event)
  assert.equal(state.length, 0)
  deliver({ source: parent, origin, data }); assert.deepEqual(state.at(-1), { kind: "design", design: data.design, locale: "de" })
  for (const patch of [{ locale: "fr" }, { design: { ...data.design, heroHref: "/api/admin" } }, { draftKey: "unexpected" }]) {
    deliver({ source: parent, origin, data: { ...data, ...patch } }); assert.deepEqual(state.at(-1), { kind: "invalid" })
  }
  const length = state.length; stop(); deliver({ source: parent, origin, data }); assert.equal(state.length, length)
})
