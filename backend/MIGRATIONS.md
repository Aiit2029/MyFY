# MyFY financial migration and legacy refund operations

## Safety boundary

The audit module is independent of application settings/session/ORM imports. It never
loads `.env` and **requires `--db-url-env NAME` (preferred) or `--db-url`**. No migration runs at application startup.
Default invocation uses metadata inspection and SELECTs in a MySQL read-only transaction
(or an existing SQLite file opened `mode=ro` with `query_only`). Use a SELECT-only DB
account as defense in depth. Protect output: it contains refund/order identifiers and
amounts. Avoid putting credentials into shared shell history/process logs.

These tools have not been run against any business database. Do not run examples against
one without separately approved backup, maintenance and reconciliation procedures.

## Supported starting point

Version `0001_myfy_financial_support` supports the financial subset of the current
`8b32059` ORM: signed BIGINT identities, order/refund unique numbers and foreign keys,
DECIMAL(12,2) amounts, integer financial/fulfillment/refund statuses, and InnoDB on MySQL.
The validator checks required columns, type/precision/nullability, primary keys, unique
number constraints and financial foreign keys. Extra application columns are retained;
this is **not a full application-schema equivalence certificate**.

The root historical `ddl.sql` is **not a supported starting schema**, even if empty:
it lacks `paid_amount`, `refunded_amount`, payment/fulfillment statuses and the refund
entity and uses unsigned IDs. Both empty and populated early schemas are blocked.
Missing financial fields are never backfilled from total/status; no amount or success
outcome is inferred. A separate reviewed import migration with authoritative payment
records is needed. Do not run `create_all` and assume it alters old tables.

## Read-only first

From the backend directory, with the project environment activated:

```powershell
# Provision MYFY_AUDIT_URL through a protected environment/secret mechanism first.
python -m app.db.migration_audit --db-url-env MYFY_AUDIT_URL
```

No URL default exists. A nonexistent SQLite audit target is rejected without creating
it. JSON output reports blockers, missing support tables, recorded version and all
legacy refunds (numbers outside `V2-REFUND-`). Their stored status is informational,
**not evidence of gateway success**. Receipt presence is reported but is explicitly NOT
proof that its fingerprint/ledger is valid; the runtime reconciliation guard verifies
that separately. Audit remains `review_required` for any legacy rows, including rows
with receipts. It never claims those rows resolved.

Exit codes: **0** verified support schema and no legacy rows/blockers; **2** blocked,
migration needed, or legacy review required; **3** DB operation failed (sanitized error).
Thus an apply can succeed structurally and still exit 2 because financial review remains.
The audit also rejects invalid monetary/status values and orphan/cross-shop refund rows.
It reports recorded-success totals, pending reservations, and aggregate discrepancies per order.
Legacy discrepancies remain explicit review items (stored statuses are not settlement evidence);
V2-only inconsistencies and paid amounts exceeding order totals are hard blockers.
It does not certify external settlements or receipt validity.

## Explicit additive migration

1. Back up and validate restore capability. Stop **all writers**, callbacks, jobs and app
   workers; MySQL advisory locking only serializes this migration tool, not business code.
2. Review the read-only report using a separate approved write-capable identity.
3. Execute only with explicit intent:

```powershell
python -m app.db.migration_audit --db-url-env MYFY_MIGRATION_URL --expect-database DATABASE --apply --ack-maintenance
```

Creates only `document_sequence`, `refund_reconciliation_receipts`, and
`myfy_schema_versions`. Never changes order/refund data or existing columns. Sequence:
`kind VARCHAR(16) PRIMARY KEY, value BIGINT NOT NULL`. Reconciliation receipts have
`order_id BIGINT PRIMARY KEY REFERENCES order(id)`, `shop_id BIGINT REFERENCES shop(id)`,
required `plan_hash VARCHAR(64)`, `operator VARCHAR(255)`, `evidence_reference TEXT`,
`plan_json TEXT`, `before_json TEXT`, `after_json TEXT`, `legacy_fingerprint VARCHAR(64)`,
`created_at DATETIME`. Values are populated by the reconciliation service, not migration.

The version/checksum is inserted **only after schema verification**. Repeated completed
runs validate again without resetting counters or changing receipts. Unknown versions,
checksum mismatch, incompatible existing tables and recorded versions with missing
tables fail closed. Existing V2 numbers require an existing counter at least as large
as every suffix. Missing/behind counters or malformed numbers block: counters are never
inferred, reseeded from MAX, reset or silently repaired. Unknown sequence kinds block.

MySQL DDL implicitly commits: a crash may leave some new tables without a version row.
Re-audit and inspect the partial state, then explicitly approve recovery:

```powershell
python -m app.db.migration_audit --db-url-env MYFY_MIGRATION_URL --expect-database DATABASE --apply --ack-maintenance --resume-partial
```

Recovery verifies every existing support table and creates only missing tables before
recording the version. This flag also adopts compatible support tables created by a
fresh ORM installation. It does not drop/recreate incompatible objects. There is no
automatic down migration: rollback requires reviewed restore/manual action; never delete
receipts or restart sequences. Keep maintenance active through post-migration audit.

## Explicit legacy reconciliation / unfreeze

Schema migration does **not** unfreeze legacy refunds. The separate service
`app.services.reconciliation.reconcile_legacy_refunds` accepts a trusted operator,
evidence reference, explicit order/shop IDs, complete `expected_state` snapshot, and
one explicit outcome for **every legacy refund**, each containing exactly `id`,
`refund_number`, two-decimal `amount`, terminal `status` (2 success / 3 failed), and
`evidence_reference`. No public HTTP endpoint grants this power. Use a reviewed offline
operator script/session; caller commits only after service success.

Obtain `reconciliation_snapshot(order, rows)` via a separately authorized read; review
it and externally verify each outcome before a write run. Do not build the expected
snapshot immediately before writing and pretend that is operator review. The service
locks order then refunds and checks the supplied snapshot against the locked pre-state.
It flushes an immutable receipt with canonical plan hash, before/after snapshots and
legacy fingerprint; an exception rolls back. Exactly identical replays return the same
receipt; conflicting plans, ownership mismatches and ledger drift fail closed.

Initial scope permits legacy rows on paid orders, including existing pending rows **only
when external evidence supports the explicit per-row terminal outcome in the reviewed
plan**. No pending row is automatically interpreted as success/failure. Refund amounts
are immutable: the plan must match each existing amount. Paid-total reconstruction is
out of scope. Never change amounts/statuses separately to bypass validation. Successful reconciliation recomputes the aggregate from
explicit outcomes and existing V2 ledger, preserving pending reservations. Runtime
unfreeze requires receipt verification; a stale/forged/drifted receipt must not unlock
further financial work. No deletion or generic force-unfreeze switch exists.

The operator CLI also requires an explicit environment variable and database confirmation:

```powershell
python -m app.services.reconciliation --database-url-env MYFY_RECONCILIATION_URL --expect-database DATABASE --shop-id 1 --order-id 123 --snapshot
python -m app.services.reconciliation --database-url-env MYFY_RECONCILIATION_URL --expect-database DATABASE --shop-id 1 --order-id 123 --plan reviewed-plan.json --operator OPERATOR --evidence-reference EVIDENCE
# Only after reviewing the rollback-only result (MySQL apply only):
python -m app.services.reconciliation --database-url-env MYFY_RECONCILIATION_URL --expect-database DATABASE --shop-id 1 --order-id 123 --plan reviewed-plan.json --operator OPERATOR --evidence-reference EVIDENCE --apply --confirm-apply 1:123
```

The plan JSON contains `expected_state` and `legacy_outcomes`. Default plan execution
validates and flushes DML inside a transaction, then rolls back: it is **not** a SELECT-only
audit and requires a write-capable account. MySQL plan execution first requires verified
InnoDB structures and the recorded migration version; SQLite is only a local dry-run/test lane.
`--apply` and matching `--confirm-apply shop:order` explicitly authorize commit.
Snapshot mode performs no DML, but takes row locks for a consistent order/refund snapshot.
Credentials belong in the explicitly named process environment, not command-line arguments,
`.env` defaults, logs or the plan file. Use a dedicated Session; failures roll back that
Session's entire transaction. Do not mix unrelated writes into an operator session.

Receipts are immutable through ORM update/delete hooks, not cryptographic signatures or
DB-admin-proof storage. Restrict direct database writes; a privileged administrator can
bypass application hooks. Stored fingerprints detect ordinary drift, but external evidence
truth is still a human review responsibility. No network request verifies an evidence reference.

## Isolated tests and limits

```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_migration_audit.py -q
```

Unit tests use fresh SQLite files in pytest temporary directories. The repository
conftest overrides the application URL before app imports. Optional `FECIFY_TEST_MYSQL=1`
uses that fixture's UUID-created `fecify_test_*` database only, retained rather than
DROPped; never supply a business database for tests. The optional migration test creates a second UUID-only `fecify_test_migration_*`
schema, builds only the supported baseline, and exercises absent support-table creation
and repeat verification without altering the suite-shared schema. Default execution does
not connect to MySQL. Final integrated verification (2026-11-15): SQLite **89 passed,
4 skipped, 1 warning in 18.40s**; MySQL **93 passed, 1 warning in 20.98s**. The four SQLite
skips cover MySQL migration and financial row-lock concurrency. MySQL covers fresh
supported baseline migration, same/conflicting concurrent reconciliation plans, explicit
CLI apply, and normal refund endpoints after verified legacy repair. The final suite DB
`fecify_test_8924201a90ec4b43807675c79e1acc2f` and separate migration/CLI UUID databases
were retained (no DROP); their full set of names was not captured in this report.
The remaining warning is the existing Starlette/httpx deprecation. Application code and
all touched/new tests pass Ruff; full tests lint retains pre-existing F841 in
`tests/test_extended.py:26`. Real MySQL implicit-commit crash recovery and competing
migration-lock contention were not exercised; simulated interruption recovery is covered
on SQLite. Audit reads cannot guarantee stable schema during concurrent DDL/writers;
migration requires maintenance. Large ledgers are read into memory; plan capacity before use.
