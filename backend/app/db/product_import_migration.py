"""Fail-closed additive schema audit/migration for Shopify product imports."""

from __future__ import annotations

import argparse
import json
import os
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKey,
    MetaData,
    String,
    Table,
    Text,
    create_engine,
    inspect,
)
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.engine import make_url

VERSION = "0001_product_import_provenance"
metadata = MetaData()
shop = Table("shop", metadata, Column("id", BigInteger, primary_key=True))
product = Table("product", metadata, Column("id", BigInteger, primary_key=True))
BATCH = Table(
    "product_import_batch",
    metadata,
    Column("shop_id", BigInteger, ForeignKey("shop.id"), primary_key=True),
    Column("source_store", String(64), primary_key=True),
    Column("file_digest", String(64), primary_key=True),
    Column("confirmation_digest", String(64), nullable=False),
    Column("account_id", BigInteger, nullable=False),
    Column("currency", String(3), nullable=False),
    Column("result_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("created_at", DateTime, nullable=False),
)
SOURCE = Table(
    "product_import_source",
    metadata,
    Column("shop_id", BigInteger, ForeignKey("shop.id"), primary_key=True),
    Column("source_store", String(64), primary_key=True),
    Column("handle_hash", String(64), primary_key=True),
    Column("source_handle", String(255), nullable=False),
    Column("product_id", BigInteger, ForeignKey("product.id"), nullable=False),
    Column("file_digest", String(64), nullable=False),
    Column("manifest_json", Text().with_variant(LONGTEXT(), "mysql"), nullable=False),
    Column("created_at", DateTime, nullable=False),
)
TABLES = (BATCH, SOURCE)
for _table in TABLES:
    _table.dialect_options["mysql"]["engine"] = "InnoDB"


class MigrationBlocked(RuntimeError):
    pass


def _type_ok(actual, expected, dialect):
    if getattr(actual, "unsigned", False):
        return False
    if isinstance(expected, BigInteger):
        return isinstance(actual, BigInteger) or (dialect == "sqlite" and actual.__class__.__name__ == "INTEGER")
    if isinstance(expected, Text):
        if dialect == "mysql":
            return actual.__class__.__name__.lower() == "longtext"
        return actual.__class__.__name__.lower() in ("text", "clob")
    if isinstance(expected, String):
        return isinstance(actual, String) and not isinstance(actual, Text) and actual.length == expected.length
    if isinstance(expected, DateTime):
        return isinstance(actual, DateTime)
    return False


def table_issues(conn, table):
    ins = inspect(conn)
    if not ins.has_table(table.name):
        return [f"missing table: {table.name}"]
    cols = {c["name"]: c for c in ins.get_columns(table.name)}
    out = []
    for col in table.columns:
        got = cols.get(col.name)
        if got is None:
            out.append(f"missing column: {table.name}.{col.name}")
        elif not _type_ok(got["type"], col.type, conn.dialect.name) or got["nullable"] != col.nullable:
            out.append(f"incompatible column: {table.name}.{col.name}")
    if set(ins.get_pk_constraint(table.name).get("constrained_columns") or ()) != {c.name for c in table.primary_key}:
        out.append(f"incompatible primary key: {table.name}")
    fks = ins.get_foreign_keys(table.name)
    for col in table.columns:
        for fk in col.foreign_keys:
            if not any(
                x["constrained_columns"] == [col.name]
                and x["referred_table"] == fk.column.table.name
                and x["referred_columns"] == [fk.column.name]
                for x in fks
            ):
                out.append(f"missing foreign key: {table.name}.{col.name}")
    if conn.dialect.name == "mysql" and ins.get_table_options(table.name).get("mysql_engine", "").lower() != "innodb":
        out.append(f"unsupported engine: {table.name}")
    return out


def audit(conn):
    if conn.dialect.name not in ("sqlite", "mysql"):
        return {"status": "blocked", "blockers": ["only MySQL and SQLite supported"], "missing": []}
    blockers = []
    for base in (shop, product):
        blockers += table_issues(conn, base)
    missing = []
    for table in TABLES:
        if inspect(conn).has_table(table.name):
            blockers += table_issues(conn, table)
        else:
            missing.append(table.name)
    return {
        "status": "blocked" if blockers else ("migration_required" if missing else "schema_verified"),
        "blockers": blockers,
        "missing": missing,
        "version": VERSION,
        "scope": "tables and constraints only; not full DB certification",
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


def migrate(engine, *, acknowledge_maintenance=False):
    if not acknowledge_maintenance:
        raise MigrationBlocked("explicit maintenance acknowledgement required")
    with engine.connect() as conn:
        report = audit(conn)
        if report["blockers"]:
            raise MigrationBlocked("; ".join(report["blockers"]))
        for table in TABLES:
            if table.name in report["missing"]:
                table.create(conn)
                conn.commit()
        final = audit(conn)
        if final["status"] != "schema_verified":
            raise MigrationBlocked("post-DDL verification failed")
        return final


def main(argv=None):
    p = argparse.ArgumentParser()
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--db-url")
    g.add_argument("--db-url-env")
    p.add_argument("--apply", action="store_true")
    p.add_argument("--ack-maintenance", action="store_true")
    p.add_argument("--expect-database")
    a = p.parse_args(argv)
    engine = None
    try:
        raw = os.environ.get(a.db_url_env) if a.db_url_env else a.db_url
        if not raw:
            raise MigrationBlocked("explicit URL missing")
        url = make_url(raw)
        if a.apply and (not a.ack_maintenance or a.expect_database != url.database):
            raise MigrationBlocked("apply requires acknowledgement and exact --expect-database")
        if not a.apply and (a.ack_maintenance or a.expect_database):
            p.error("maintenance flags require --apply")
        if url.get_backend_name() == "sqlite" and not a.apply:
            if not url.database or url.database == ":memory:" or not Path(url.database).is_file():
                p.error("read-only SQLite target must already exist")
            url = url.set(
                database="file:" + Path(url.database).resolve().as_posix(), query={"mode": "ro", "uri": "true"}
            )
        engine = create_engine(url)
        if a.apply:
            result = migrate(engine, acknowledge_maintenance=True)
        else:
            with readonly_connection(engine) as conn:
                result = audit(conn)
        print(json.dumps(result))
        return 0 if result["status"] == "schema_verified" else 2
    except MigrationBlocked as e:
        print(json.dumps({"status": "blocked", "reason": str(e)}))
        return 2
    except Exception:
        print(json.dumps({"status": "error", "reason": "database operation failed; no success claimed"}))
        return 3
    finally:
        if engine is not None:
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
