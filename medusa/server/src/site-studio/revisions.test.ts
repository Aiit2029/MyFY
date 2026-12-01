import assert from "node:assert/strict"
import test from "node:test"
import { applyCommand, toAdminState, type Revision, type RevisionRepository } from "./revisions"
import { sampleDesign } from "./fixtures.test-helper"
import type { Site } from "./sites"

function repository(): RevisionRepository {
  const rows: Record<Site, Revision[]> = { north: [], craft: [] }
  return {
    async latest(site) { return rows[site].at(-1) },
    async publicationAt(site, revision) { return rows[site].find(row => row.revision === revision) },
    async append(site, row) {
      if (rows[site].some(existing => existing.revision === row.revision)) return false
      rows[site].push(structuredClone(row))
      return true
    },
  }
}

test("blank state cannot publish/rollback; a saved draft is not live", async () => {
  const repo = repository()
  assert.deepEqual(toAdminState(await repo.latest("north")), { revision: 0, draft: null, published: null, canRollback: false })
  for (const action of ["publish", "rollback"] as const) {
    await assert.rejects(applyCommand(repo, "north", { action, revision: 0 }), { status: 422 })
  }
  const design = sampleDesign()
  assert.deepEqual(await applyCommand(repo, "north", { action: "save", revision: 0, design }), { revision: 1, draft: design, published: null, canRollback: false })
  assert.equal(await repo.latest("craft"), undefined)
})

test("rollback consumes publish history, including brand default, without discarding newer draft edits", async () => {
  const repo = repository()
  const first = sampleDesign("First"), second = sampleDesign("Second"), work = sampleDesign("Never published")
  await applyCommand(repo, "north", { action: "save", revision: 0, design: first })
  await applyCommand(repo, "north", { action: "publish", revision: 1 })
  await assert.rejects(applyCommand(repo, "north", { action: "publish", revision: 2 }), { status: 422 })
  await applyCommand(repo, "north", { action: "save", revision: 2, design: second })
  await applyCommand(repo, "north", { action: "publish", revision: 3 })
  await applyCommand(repo, "north", { action: "save", revision: 4, design: work })
  assert.deepEqual(await applyCommand(repo, "north", { action: "rollback", revision: 5 }), { revision: 6, draft: work, published: first, canRollback: true })
  assert.deepEqual(await applyCommand(repo, "north", { action: "rollback", revision: 6 }), { revision: 7, draft: work, published: null, canRollback: false })
  await assert.rejects(applyCommand(repo, "north", { action: "rollback", revision: 7 }), { status: 422 })
  assert.deepEqual(await applyCommand(repo, "north", { action: "publish", revision: 7 }), { revision: 8, draft: work, published: work, canRollback: true })
  assert.deepEqual(await applyCommand(repo, "north", { action: "rollback", revision: 8 }), { revision: 9, draft: work, published: null, canRollback: false })
})

test("competing first saves and subsequent actions have one winner per site and per revision", async () => {
  const repo = repository()
  const outcomes = await Promise.allSettled(["One", "Two"].map(title => applyCommand(repo, "north", { action: "save", revision: 0, design: sampleDesign(title) })))
  assert.deepEqual(outcomes.map(outcome => outcome.status === "fulfilled" ? 200 : outcome.reason.status).sort(), [200, 409])
  const [north, craft] = await Promise.all([
    applyCommand(repo, "north", { action: "publish", revision: 1 }),
    applyCommand(repo, "craft", { action: "save", revision: 0, design: sampleDesign("Craft only") }),
  ])
  assert.equal(north.revision, 2)
  assert.equal(craft.revision, 1)
  await assert.rejects(applyCommand(repo, "north", { action: "rollback", revision: 1 }), { status: 409 })
  await assert.rejects(applyCommand(repo, "craft", { action: "save", revision: 2, design: sampleDesign() }), { status: 409 })
  assert.equal(toAdminState(await repo.latest("north")).canRollback, true)
  assert.equal(toAdminState(await repo.latest("craft")).published, null)
})
