import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite"
import knex from "knex"
import type { Client } from "knex"
import { Migration20261201000000 } from "../modules/site-studio/migrations/Migration20261201000000"

class MemorySqlite {
  readonly db = new DatabaseSync(":memory:")
  constructor() { this.db.exec("PRAGMA foreign_keys=ON") }
  prepare(sql: string) {
    const statement = this.db.prepare(sql) as StatementSync & { columns(): unknown[] }
    return {
      reader: statement.columns().length > 0,
      all: (bindings: SQLInputValue[]) => statement.all(...bindings).map(row => ({ ...row })),
      run: (bindings: SQLInputValue[]) => statement.run(...bindings),
    }
  }
  close() { this.db.close() }
}

class MemoryClient extends require("knex/lib/dialects/better-sqlite3") {
  _driver() { return MemorySqlite }
}

export async function memoryDb() {
  const db = knex({ client: MemoryClient as unknown as typeof Client, connection: { filename: ":memory:" }, pool: { min: 1, max: 1 }, useNullAsDefault: true })
  await db.raw("create table sales_channel (id text primary key, is_disabled boolean not null default false, deleted_at timestamptz)")
  const migration = new Migration20261201000000(null as never, null as never)
  await migration.up()
  for (const sql of migration.getQueries()) await db.raw(String(sql))
  return db
}
