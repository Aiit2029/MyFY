import { test } from "node:test"
import assert from "node:assert/strict"
import { checkRateLimit, requestClientKey } from "../src/lib/util/rate-limit.ts"

test("checkRateLimit enforces per-key quota and resets after window", async () => {
  const key = `test-limit-${Date.now()}`
  const r1 = checkRateLimit(key, 2, 120)
  const r2 = checkRateLimit(key, 2, 120)
  const r3 = checkRateLimit(key, 2, 120)

  assert.equal(r1.allowed, true)
  assert.equal(r1.remaining, 1)
  assert.equal(r2.allowed, true)
  assert.equal(r2.remaining, 0)
  assert.equal(r3.allowed, false)
  assert.ok(r3.retryAfterSeconds >= 1)

  await new Promise((resolve) => setTimeout(resolve, 150))
  const r4 = checkRateLimit(key, 2, 120)
  assert.equal(r4.allowed, true)
})

test("requestClientKey prefers first x-forwarded-for IP", () => {
  const req = new Request("http://localhost:8000/api/ai-chat", {
    headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
  })
  assert.equal(requestClientKey(req, "ai-chat"), "ai-chat:203.0.113.10")
})
