"""Explicit additive publication schema audit; no app configuration/default DB."""

import argparse
import json
import os
from pathlib import Path

from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, MetaData, String, Table, Text, create_engine, inspect
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.engine import make_url

from app.db.image_migration_schema import readonly_connection
from app.db.product_import_migration import MigrationBlocked, table_issues

VERSION = "0001_publication_review"
metadata = MetaData()
BASELINE = [
    Table(name, metadata, Column("id", BigInteger, primary_key=True), mysql_engine="InnoDB")
    for name in ("shop", "product", "manager_account")
]
EPOCH = Table(
    "product_publication_epoch",
    metadata,
    Column("shop_id", BigInteger, ForeignKey("shop.id"), primary_key=True),
    Column("value", BigInteger, nullable=False),
    mysql_engine="InnoDB",
)
REVIEW = Table(
    "product_publication_review",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("product_id", BigInteger, ForeignKey("product.id"), nullable=False),
    Column("reviewer_id", BigInteger, ForeignKey("manager_account.id"), nullable=False),
    Column("rules_version", String(32), nullable=False),
    Column("snapshot_digest", String(64), nullable=False),
    Column("evidence_digest", String(64), nullable=False),
    Column("snapshot_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("evidence_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("created_at", DateTime, nullable=False),
    Column("expires_at", DateTime, nullable=False),
    mysql_engine="InnoDB",
)
EVENT = Table(
    "product_publication_event",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("review_id", String(36), ForeignKey("product_publication_review.id"), unique=True, nullable=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("product_id", BigInteger, ForeignKey("product.id"), nullable=False),
    Column("actor_id", BigInteger, ForeignKey("manager_account.id"), nullable=False),
    Column("kind", String(16), nullable=False),
    Column("snapshot_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("created_at", DateTime, nullable=False),
    mysql_engine="InnoDB",
)
TABLES = (EPOCH, REVIEW, EVENT)


def audit(conn):
    if conn.dialect.name not in ("sqlite", "mysql"):
        return {"status": "blocked", "missing": [], "blockers": ["Unsupported database"]}
    ins = inspect(conn)
    blockers, missing = [], []
    for base in BASELINE:
        blockers.extend(table_issues(conn, base))
    for table in TABLES:
        if not ins.has_table(table.name):
            missing.append(table.name)
            continue
        blockers.extend(table_issues(conn, table))
        if {c["name"] for c in ins.get_columns(table.name)} != set(table.c.keys()):
            blockers.append(f"unexpected columns: {table.name}")
        fks = ins.get_foreign_keys(table.name)
        if len(fks) != len(table.foreign_keys) or any(
            fk.get("referred_schema") not in (None, ins.default_schema_name)
            or fk.get("options", {}).get("ondelete", "NO ACTION").upper() not in ("NO ACTION", "RESTRICT")
            or fk.get("options", {}).get("onupdate", "NO ACTION").upper() not in ("NO ACTION", "RESTRICT")
            for fk in fks
        ):
            blockers.append(f"unexpected foreign keys: {table.name}")
        unique = {tuple(u["column_names"]) for u in ins.get_unique_constraints(table.name)}
        unique.update(tuple(u["column_names"]) for u in ins.get_indexes(table.name) if u.get("unique"))
        expected = {("review_id",)} if table.name == EVENT.name else set()
        if unique != expected:
            blockers.append(f"unexpected unique constraints: {table.name}")
    return {
        "version": VERSION,
        "status": "blocked" if blockers else ("migration_required" if missing else "schema_verified"),
        "missing": missing,
        "blockers": blockers,
        "scope": "Publication tables only; not business evidence or full database certification",
    }


def migrate(engine, *, acknowledge_maintenance=False):
    if not acknowledge_maintenance:
        raise MigrationBlocked("Stop all writers and explicitly acknowledge maintenance")
    with engine.connect() as conn:
        before = audit(conn)
        if before["blockers"]:
            raise MigrationBlocked("; ".join(before["blockers"]))
        for table in TABLES:
            if table.name in before["missing"]:
                table.create(conn)
                conn.commit()
        result = audit(conn)
        if result["status"] != "schema_verified":
            raise MigrationBlocked("Post-DDL verification failed; retain partial state and inspect before retry")
        return result


def main(argv=None):
    parser = argparse.ArgumentParser(description="Read-only publication schema audit, explicit additive migration")
    parser.add_argument("--db-url-env", required=True)
    parser.add_argument("--expect-database")
    parser.add_argument("--ack-maintenance", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    engine = None
    try:
        raw = os.environ.get(args.db_url_env)
        if not raw:
            raise MigrationBlocked("Explicit URL required; no default configuration fallback")
        url = make_url(raw)
        if args.expect_database and args.expect_database != url.database:
            raise MigrationBlocked("Target database mismatch")
        if args.apply and (not args.expect_database or not args.ack_maintenance):
            raise MigrationBlocked("Apply requires exact database and maintenance confirmation")
        if args.ack_maintenance and not args.apply:
            raise MigrationBlocked("Maintenance acknowledgement requires apply")
        if url.get_backend_name() == "sqlite" and not args.apply:
            if not url.database or not Path(url.database).is_file():
                raise MigrationBlocked("Read-only SQLite requires an existing file")
            url = url.set(
                database="file:" + Path(url.database).resolve().as_posix(), query={"mode": "ro", "uri": "true"}
            )
        engine = create_engine(url)
        if args.apply:
            result = migrate(engine, acknowledge_maintenance=True)
        else:
            with readonly_connection(engine) as conn:
                result = audit(conn)
        print(json.dumps(result))
        return 0 if result["status"] == "schema_verified" else 2
    except MigrationBlocked as exc:
        print(json.dumps({"status": "blocked", "reason": str(exc)}))
        return 2
    except Exception:
        print(json.dumps({"status": "error", "reason": "Database operation failed; no success claimed"}))
        return 3
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
