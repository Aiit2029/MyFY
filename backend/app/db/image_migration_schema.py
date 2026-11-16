"""Additive image-receipt schema utility; never imports application settings.

Stop all writers before apply. MySQL DDL commits independently: a failed run may
leave the receipt table created; repeat audits it rather than resetting it.
"""

from __future__ import annotations

import argparse
import json
import os
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, MetaData, String, Table, Text, create_engine, inspect
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.engine import make_url

from app.db.product_import_migration import MigrationBlocked, table_issues

VERSION = "0001_product_image_migration_receipt"
metadata = MetaData()
shop = Table("shop", metadata, Column("id", BigInteger, primary_key=True), mysql_engine="InnoDB")
product = Table("product", metadata, Column("id", BigInteger, primary_key=True), mysql_engine="InnoDB")
IMAGE = Table(
    "product_image_migration",
    metadata,
    Column("product_id", BigInteger, ForeignKey("product.id"), primary_key=True),
    Column("shop_id", BigInteger, ForeignKey("shop.id"), nullable=False),
    Column("source_digest", String(64), nullable=False),
    Column("state_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("updated_at", DateTime, nullable=False),
    mysql_engine="InnoDB",
)


def audit(conn):
    """Metadata inspection only; no receipt/product/business rows are read."""
    blockers = []
    missing = []
    if conn.dialect.name not in ("mysql", "sqlite"):
        blockers.append("only MySQL and SQLite supported")
    else:
        for base in (shop, product):
            blockers.extend(table_issues(conn, base))
        ins = inspect(conn)
        if not ins.has_table(IMAGE.name):
            missing.append(IMAGE.name)
        else:
            blockers.extend(table_issues(conn, IMAGE))
            if {c["name"] for c in ins.get_columns(IMAGE.name)} != set(IMAGE.c.keys()):
                blockers.append("unexpected receipt columns")
            fks = ins.get_foreign_keys(IMAGE.name)
            if len(fks) != 2 or any(
                f.get("referred_schema") not in (None, ins.default_schema_name)
                or f.get("options", {}).get("ondelete", "NO ACTION").upper() not in ("NO ACTION", "RESTRICT")
                or f.get("options", {}).get("onupdate", "NO ACTION").upper() not in ("NO ACTION", "RESTRICT")
                for f in fks
            ):
                blockers.append("unexpected receipt foreign key semantics")
            if ins.get_unique_constraints(IMAGE.name) or any(i.get("unique") for i in ins.get_indexes(IMAGE.name)):
                blockers.append("unexpected receipt unique constraints")
    return {
        "status": "blocked" if blockers else "migration_required" if missing else "schema_verified",
        "missing": missing,
        "blockers": blockers,
        "version": VERSION,
        "scope": "image receipt schema and base identities only; not full DB certification",
    }


@contextmanager
def readonly_connection(engine):
    with engine.connect() as conn:
        if conn.dialect.name == "sqlite":
            conn.exec_driver_sql("PRAGMA query_only=ON")
        elif conn.dialect.name == "mysql":
            conn.exec_driver_sql("START TRANSACTION READ ONLY")
        else:
            raise MigrationBlocked("only MySQL and SQLite supported")
        try:
            yield conn
        finally:
            conn.rollback()
            if conn.dialect.name == "sqlite":
                conn.exec_driver_sql("PRAGMA query_only=OFF")
                conn.rollback()


def migrate(engine, *, acknowledge_maintenance=False):
    if not acknowledge_maintenance:
        raise MigrationBlocked("stop all writers and acknowledge maintenance before apply")
    with engine.connect() as conn:
        report = audit(conn)
        if report["blockers"]:
            raise MigrationBlocked("; ".join(report["blockers"]))
        if report["missing"]:
            IMAGE.create(conn)
            conn.commit()
        result = audit(conn)
        if result["status"] != "schema_verified":
            raise MigrationBlocked("post-DDL verification failed; no verified schema claimed")
        return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--db-url-env", help="explicit environment variable containing URL; preferred")
    target.add_argument("--db-url", help="explicit URL; credentials are visible in process arguments")
    parser.add_argument("--expect-database")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--ack-maintenance", action="store_true")
    args = parser.parse_args(argv)
    engine = None
    try:
        raw = os.environ.get(args.db_url_env) if args.db_url_env else args.db_url
        if not raw:
            raise MigrationBlocked("explicit URL missing; no .env/default fallback")
        url = make_url(raw)
        if args.apply and (
            not args.ack_maintenance or not args.expect_database or args.expect_database != url.database
        ):
            raise MigrationBlocked("apply requires maintenance acknowledgement and exact --expect-database")
        if not args.apply and args.ack_maintenance:
            raise MigrationBlocked("maintenance acknowledgement requires --apply")
        if args.expect_database and args.expect_database != url.database:
            raise MigrationBlocked("target database mismatch")
        if url.get_backend_name() == "sqlite" and not args.apply:
            if not url.database or url.database == ":memory:" or not Path(url.database).is_file():
                raise MigrationBlocked("read-only SQLite target must be an existing file")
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
        print(json.dumps({"status": "error", "reason": "database operation failed; no success claimed"}))
        return 3
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
