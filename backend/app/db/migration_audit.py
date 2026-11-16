"""Explicit-target, fail-closed MyFY financial schema audit and additive migration.

Deliberately imports neither app settings nor ORM/session: no .env/default DB.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from contextlib import contextmanager
from datetime import UTC, datetime

from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    MetaData,
    Numeric,
    String,
    Table,
    Text,
    create_engine,
    inspect,
    select,
    text,
)
from sqlalchemy.sql.sqltypes import Float

VERSION = "0001_myfy_financial_support"
SPEC = "0001:current-8b32059-financial-schema:document_sequence:refund_reconciliation_receipts:v1"
CHECKSUM = hashlib.sha256(SPEC.encode()).hexdigest()
metadata = MetaData()
shop = Table("shop", metadata, Column("id", BigInteger, primary_key=True))
orders = Table(
    "order",
    metadata,
    Column("id", BigInteger, primary_key=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("order_number", String(64), nullable=False, unique=True),
    Column("payment_status", Integer, nullable=False),
    Column("fulfillment_status", Integer, nullable=False),
    Column("status", Integer, nullable=False),
    Column("currency", String(16), nullable=False),
    *(Column(n, Numeric(12, 2), nullable=False) for n in ("total_amount", "paid_amount", "refunded_amount")),
)
refunds = Table(
    "order_refund",
    metadata,
    Column("id", BigInteger, primary_key=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("order_id", BigInteger, ForeignKey("order.id"), nullable=False),
    Column("refund_number", String(64), nullable=False, unique=True),
    Column("amount", Numeric(12, 2), nullable=False),
    Column("status", Integer, nullable=False),
    Column("gateway_refund_id", String(128)),
    Column("reason", Text),
    Column("created_at", DateTime, nullable=False),
    Column("updated_at", DateTime, nullable=False),
)
sequence = Table(
    "document_sequence",
    metadata,
    Column("kind", String(16), primary_key=True),
    Column("value", BigInteger, nullable=False),
)
receipts = Table(
    "refund_reconciliation_receipts",
    metadata,
    Column("order_id", BigInteger, ForeignKey("order.id"), primary_key=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("plan_hash", String(64), nullable=False),
    Column("operator", String(255), nullable=False),
    *(Column(n, Text, nullable=False) for n in ("evidence_reference", "plan_json", "before_json", "after_json")),
    Column("legacy_fingerprint", String(64), nullable=False),
    Column("created_at", DateTime, nullable=False),
)
versions = Table(
    "myfy_schema_versions",
    metadata,
    Column("version", String(64), primary_key=True),
    Column("checksum", String(64), nullable=False),
    Column("verified_at", DateTime, nullable=False),
)
BASELINE = (shop, orders, refunds)
ADDITIONS = (sequence, receipts, versions)
for _table in ADDITIONS:
    _table.dialect_options["mysql"]["engine"] = "InnoDB"


class MigrationBlocked(RuntimeError):
    pass


def _same_type(actual, expected, dialect):
    # Do not accept VARCHAR money, FLOAT, unknown types, or unsigned legacy DDL.
    if getattr(actual, "unsigned", False):
        return False
    if isinstance(expected, BigInteger):
        return isinstance(actual, BigInteger) or (dialect == "sqlite" and isinstance(actual, Integer))
    if isinstance(expected, Integer):
        return isinstance(actual, Integer) and not isinstance(actual, BigInteger)
    if isinstance(expected, Numeric):
        return (
            isinstance(actual, Numeric)
            and not isinstance(actual, Float)
            and actual.precision == expected.precision
            and actual.scale == expected.scale
        )
    if isinstance(expected, Text):
        return isinstance(actual, Text)
    if isinstance(expected, String):
        return isinstance(actual, String) and not isinstance(actual, Text) and actual.length == expected.length
    if isinstance(expected, DateTime):
        return isinstance(actual, DateTime)
    return False


def _table_issues(conn, table):
    inspector = inspect(conn)
    if not inspector.has_table(table.name):
        return [f"missing table: {table.name}"]
    issues = []
    actual = {c["name"]: c for c in inspector.get_columns(table.name)}
    for col in table.columns:
        found = actual.get(col.name)
        if found is None:
            issues.append(f"missing column: {table.name}.{col.name}")
        elif not _same_type(found["type"], col.type, conn.dialect.name) or found["nullable"] != col.nullable:
            issues.append(f"unsupported type/nullability: {table.name}.{col.name}")
    if set(inspector.get_pk_constraint(table.name)["constrained_columns"]) != {c.name for c in table.primary_key}:
        issues.append(f"unsupported primary key: {table.name}")
    unique = {tuple(c["column_names"]) for c in inspector.get_unique_constraints(table.name)}
    unique.update(tuple(c["column_names"]) for c in inspector.get_indexes(table.name) if c.get("unique"))
    for col in table.columns:
        if col.unique and (col.name,) not in unique:
            issues.append(f"missing unique constraint: {table.name}.{col.name}")
    fks = inspector.get_foreign_keys(table.name)
    for col in table.columns:
        for fk in col.foreign_keys:
            if not any(
                f["constrained_columns"] == [col.name]
                and f["referred_table"] == fk.column.table.name
                and f["referred_columns"] == [fk.column.name]
                for f in fks
            ):
                issues.append(f"missing foreign key: {table.name}.{col.name}")
    if conn.dialect.name == "mysql":
        engine = inspector.get_table_options(table.name).get("mysql_engine", "")
        if engine.lower() != "innodb":
            issues.append(f"unsupported non-InnoDB table: {table.name}")
    return issues


def inspect_schema(conn):
    if conn.dialect.name not in ("mysql", "sqlite"):
        return {"blockers": ["only MySQL and SQLite are supported"], "missing_additions": []}
    blockers = [issue for table in BASELINE for issue in _table_issues(conn, table)]
    missing = []
    for table in ADDITIONS:
        if inspect(conn).has_table(table.name):
            blockers.extend(_table_issues(conn, table))
        else:
            missing.append(table.name)
    applied = False
    if versions.name not in missing and not any(versions.name in b for b in blockers):
        for row in conn.execute(select(versions)).mappings():
            if row["version"] != VERSION or row["checksum"] != CHECKSUM:
                blockers.append("unknown migration version/checksum; manual review required")
            else:
                applied = True
        if applied and missing:
            blockers.append("verified version exists but support tables are missing")
    return {"blockers": blockers, "missing_additions": missing, "version_recorded": applied}


def audit(conn):
    """SELECT/metadata inspection only. Receipts are reported, never presumed valid."""
    result = inspect_schema(conn)
    result.update(version=VERSION, legacy_refunds=[], receipt_semantics="presence is NOT proof of reconciliation")
    if result["blockers"]:
        result["status"] = "blocked"
        return result
    has_receipts = receipts.name not in result["missing_additions"]
    receipt_ids = set(conn.execute(select(receipts.c.order_id)).scalars()) if has_receipts else set()
    for row in conn.execute(select(refunds).where(~refunds.c.refund_number.startswith("V2-REFUND-"))).mappings():
        result["legacy_refunds"].append(
            {
                "refund_id": row["id"],
                "order_id": row["order_id"],
                "shop_id": row["shop_id"],
                "refund_number": row["refund_number"],
                "amount": str(row["amount"]),
                "recorded_status": row["status"],
                "receipt_present": row["order_id"] in receipt_ids,
                "resolution": "requires_explicit_reconciliation_or_receipt_verification",
            }
        )
    # Audit existing reserved identifiers against persisted sequence; never derive/seed counters.
    counters = (
        dict(conn.execute(select(sequence.c.kind, sequence.c.value)).all())
        if sequence.name not in result["missing_additions"]
        else {}
    )
    for table, column, kind in ((orders, orders.c.order_number, "ORDER"), (refunds, refunds.c.refund_number, "REFUND")):
        prefix = f"V2-{kind}-"
        for number in conn.execute(select(column).where(column.startswith(prefix))).scalars():
            suffix = number[len(prefix) :]
            if len(suffix) != 20 or not suffix.isascii() or not suffix.isdigit() or int(suffix) <= 0:
                result["blockers"].append(f"malformed reserved identifier in {table.name}")
            elif counters.get(kind, 0) < int(suffix):
                result["blockers"].append(f"sequence behind existing {kind} identifier; manual recovery required")
    from decimal import Decimal, InvalidOperation

    def valid_money(value):
        try:
            value = Decimal(str(value))
            return (
                value.is_finite()
                and 0 <= value <= Decimal("9999999999.99")
                and value == value.quantize(Decimal("0.01"))
            )
        except (InvalidOperation, ValueError):
            return False

    for kind, value in counters.items():
        if kind not in ("ORDER", "REFUND") or type(value) is not int or not 0 <= value <= 9223372036854775807:
            result["blockers"].append("unsupported sequence kind/value")
    order_rows = {r["id"]: r for r in conn.execute(select(orders)).mappings()}
    for row in order_rows.values():
        amounts = [row[n] for n in ("total_amount", "paid_amount", "refunded_amount")]
        if (
            not all(valid_money(a) for a in amounts)
            or row["payment_status"] not in (1, 2, 3, 4, 5)
            or row["fulfillment_status"] not in (1, 2, 3)
        ):
            result["blockers"].append(f"invalid financial values/status: order {row['id']}")
        elif row["refunded_amount"] > row["paid_amount"]:
            result["blockers"].append(f"refunded exceeds paid: order {row['id']}")
    ledger = {oid: {"succeeded": Decimal("0"), "pending": Decimal("0"), "legacy": False} for oid in order_rows}
    for row in conn.execute(select(refunds)).mappings():
        parent = order_rows.get(row["order_id"])
        if parent and valid_money(row["amount"]):
            entry = ledger[row["order_id"]]
            entry["legacy"] |= not row["refund_number"].startswith("V2-REFUND-")
            if row["status"] == 2:
                entry["succeeded"] += row["amount"]
            elif row["status"] == 1:
                entry["pending"] += row["amount"]
        if not parent or parent["shop_id"] != row["shop_id"]:
            result["blockers"].append(f"orphan/cross-shop refund: {row['id']}")
        if not valid_money(row["amount"]) or row["amount"] <= 0 or row["status"] not in (1, 2, 3):
            result["blockers"].append(f"invalid refund amount/status: {row['id']}")
    result["ledger_discrepancies"] = []
    for oid, entry in ledger.items():
        row = order_rows[oid]
        reasons = []
        if row["paid_amount"] > row["total_amount"]:
            reasons.append("paid_exceeds_total")
        if entry["succeeded"] != row["refunded_amount"]:
            reasons.append("stored_refunded_differs_from_recorded_successes")
        if entry["succeeded"] + entry["pending"] > row["paid_amount"]:
            reasons.append("recorded_successes_plus_pending_exceed_paid")
        if entry["legacy"] and entry["pending"]:
            reasons.append("legacy_pending_outcome_and_prior_accounting_ambiguous")
        if reasons:
            result["ledger_discrepancies"].append(
                {
                    "order_id": oid,
                    "reasons": reasons,
                    "recorded_succeeded": str(entry["succeeded"]),
                    "pending_reservations": str(entry["pending"]),
                    "stored_refunded": str(row["refunded_amount"]),
                    "paid": str(row["paid_amount"]),
                    "legacy_present": entry["legacy"],
                    "external_success_verified": False,
                }
            )
            if not entry["legacy"] or "paid_exceeds_total" in reasons:
                result["blockers"].append(f"ledger discrepancy: order {oid}")
    result["status"] = (
        "blocked"
        if result["blockers"]
        else (
            "review_required"
            if result["legacy_refunds"]
            else "schema_verified"
            if result["version_recorded"]
            else "migration_required"
        )
    )
    return result


@contextmanager
def readonly_connection(engine):
    with engine.connect() as conn:
        if conn.dialect.name == "mysql":
            conn.exec_driver_sql("START TRANSACTION READ ONLY")
        elif conn.dialect.name == "sqlite":
            conn.exec_driver_sql("PRAGMA query_only=ON")
        else:
            raise MigrationBlocked("only MySQL and SQLite are supported")
        try:
            yield conn
        finally:
            conn.rollback()
            if conn.dialect.name == "sqlite":
                conn.exec_driver_sql("PRAGMA query_only=OFF")
                conn.rollback()


def migrate(engine, *, acknowledge_maintenance=False, resume_partial=False):
    """Add support tables only. Caller must stop ALL writers and retain a backup."""
    if not acknowledge_maintenance:
        raise MigrationBlocked("explicit maintenance acknowledgement required")
    with engine.connect() as conn:
        locked = False
        try:
            if conn.dialect.name == "mysql":
                locked = conn.scalar(text("SELECT GET_LOCK('myfy_schema_migration', 0)")) == 1
                if not locked:
                    raise MigrationBlocked("another migration holds the advisory lock")
                conn.commit()
            report = audit(conn)
            if report["blockers"]:
                raise MigrationBlocked("; ".join(report["blockers"]))
            if report["version_recorded"]:
                return report
            present = [t.name for t in ADDITIONS if t.name not in report["missing_additions"]]
            if present and not resume_partial:
                raise MigrationBlocked(
                    "unversioned/partial support tables exist; inspect then explicitly --resume-partial"
                )
            conn.commit()
            # MySQL DDL implicitly commits. On interruption, re-audit; never drop/recreate.
            for table in ADDITIONS:
                if table.name in report["missing_additions"]:
                    table.create(conn)
                    conn.commit()
            verified = inspect_schema(conn)
            if verified["blockers"] or verified["missing_additions"]:
                raise MigrationBlocked("post-DDL verification failed; version NOT recorded")
            conn.execute(
                versions.insert().values(
                    version=VERSION, checksum=CHECKSUM, verified_at=datetime.now(UTC).replace(tzinfo=None)
                )
            )
            conn.commit()
            return audit(conn)
        finally:
            conn.rollback()
            if locked:
                conn.execute(text("SELECT RELEASE_LOCK('myfy_schema_migration')"))
                conn.commit()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--db-url", help="explicit URL (visible in process arguments)")
    target.add_argument("--db-url-env", help="explicit environment variable name containing URL; never .env")
    parser.add_argument("--expect-database", help="required apply target database name/path confirmation")
    parser.add_argument("--apply", action="store_true", help="write additive migration (default: read-only audit)")
    parser.add_argument("--ack-maintenance", action="store_true")
    parser.add_argument("--resume-partial", action="store_true")
    args = parser.parse_args(argv)
    import os
    from pathlib import Path

    from sqlalchemy.engine import make_url

    engine = None
    try:
        raw_url = os.environ.get(args.db_url_env) if args.db_url_env else args.db_url
        if not raw_url:
            raise MigrationBlocked("explicit URL environment variable is empty/missing")
        url = make_url(raw_url)
        if args.apply and (not args.expect_database or args.expect_database != url.database):
            raise MigrationBlocked("--expect-database must exactly match target database name/path")
        if url.get_backend_name() == "sqlite" and not args.apply:
            if not url.database or url.database == ":memory:" or not Path(url.database).is_file():
                parser.error("read-only SQLite audit requires an existing explicit file")
            # URI read-only mode prevents accidental creation or writes before PRAGMA.
            url = url.set(
                database="file:" + Path(url.database).resolve().as_posix(), query={"mode": "ro", "uri": "true"}
            )
        engine = create_engine(url)
        if args.apply:
            report = migrate(engine, acknowledge_maintenance=args.ack_maintenance, resume_partial=args.resume_partial)
        else:
            if args.ack_maintenance or args.resume_partial:
                parser.error("write acknowledgements require --apply")
            with readonly_connection(engine) as conn:
                report = audit(conn)
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0 if report["status"] == "schema_verified" else 2
    except MigrationBlocked as exc:
        print(json.dumps({"status": "blocked", "reason": str(exc)}))
        return 2
    except Exception:
        # Avoid leaking passwords/DSNs or business row values from driver exceptions.
        print(json.dumps({"status": "error", "reason": "database operation failed; no success claimed"}))
        return 3
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
