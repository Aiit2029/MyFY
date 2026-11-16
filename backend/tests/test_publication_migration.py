"""Publication DDL is opt-in and tested only in newly created databases."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.exc import DBAPIError

from app.db import publication_migration as migration


@pytest.fixture
def isolated_schema(tmp_path):
    engine = create_engine("sqlite:///" + (tmp_path / "publication.sqlite").as_posix())
    migration.metadata.create_all(engine, tables=migration.BASELINE)
    yield engine
    engine.dispose()


def test_audit_readonly_then_repeat_preserves_rows(isolated_schema):
    engine = isolated_schema
    with migration.readonly_connection(engine) as conn:
        report = migration.audit(conn)
        assert report["status"] == "migration_required" and len(report["missing"]) == 3
        with pytest.raises(DBAPIError):
            conn.execute(text("CREATE TABLE forbidden (id INTEGER)"))
    # The read-only helper resets pooled SQLite query_only on exit.
    with pytest.raises(migration.MigrationBlocked):
        migration.migrate(engine)
    assert migration.migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    with engine.begin() as conn:
        for base in migration.BASELINE:
            conn.execute(base.insert().values(id=1))
        conn.execute(migration.EPOCH.insert().values(shop_id=1, value=12))
        conn.execute(
            migration.REVIEW.insert().values(
                id=str(uuid4()),
                shop_id=1,
                product_id=1,
                reviewer_id=1,
                rules_version="test",
                snapshot_digest="a" * 64,
                evidence_digest="b" * 64,
                snapshot_json="{}",
                evidence_json="{}",
                created_at=datetime.now(UTC).replace(tzinfo=None),
                expires_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
    assert migration.migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    with engine.connect() as conn:
        assert conn.scalar(select(migration.EPOCH.c.value)) == 12
        assert len(conn.execute(select(migration.REVIEW)).all()) == 1


def test_partial_create_resume_without_reset(isolated_schema, monkeypatch):
    original = migration.REVIEW.create

    def interrupt(*args, **kwargs):
        raise RuntimeError("simulated DDL failure")

    monkeypatch.setattr(migration.REVIEW, "create", interrupt)
    with pytest.raises(RuntimeError, match="DDL failure"):
        migration.migrate(isolated_schema, acknowledge_maintenance=True)
    assert inspect(isolated_schema).has_table(migration.EPOCH.name)
    assert not inspect(isolated_schema).has_table(migration.REVIEW.name)
    monkeypatch.setattr(migration.REVIEW, "create", original)
    assert migration.migrate(isolated_schema, acknowledge_maintenance=True)["status"] == "schema_verified"


@pytest.mark.parametrize("mutation", ["extra-column", "extra-unique", "missing-review-unique"])
def test_incompatible_schema_refused(isolated_schema, mutation):
    migration.migrate(isolated_schema, acknowledge_maintenance=True)
    with isolated_schema.begin() as conn:
        if mutation == "extra-column":
            conn.exec_driver_sql("ALTER TABLE product_publication_epoch ADD COLUMN surprise TEXT")
        elif mutation == "extra-unique":
            conn.exec_driver_sql("CREATE UNIQUE INDEX bad_unique ON product_publication_review (product_id)")
        else:
            # Drop/rebuild only this fixture's brand-new empty event table.
            migration.EVENT.drop(conn)
            ddl = str(__import__("sqlalchemy").schema.CreateTable(migration.EVENT).compile(conn))
            ddl = ddl.replace("UNIQUE (review_id),", "")
            conn.exec_driver_sql(ddl)
    with pytest.raises(migration.MigrationBlocked):
        migration.migrate(isolated_schema, acknowledge_maintenance=True)


def test_cli_requires_named_target_and_confirms_database(isolated_schema, monkeypatch, capsys, tmp_path):
    with pytest.raises(SystemExit):
        migration.main([])
    monkeypatch.setenv("PUBLICATION_TEST_URL", str(isolated_schema.url))
    assert migration.main(["--db-url-env", "PUBLICATION_TEST_URL"]) == 2
    assert not inspect(isolated_schema).has_table(migration.EPOCH.name)
    assert (
        migration.main(
            ["--db-url-env", "PUBLICATION_TEST_URL", "--apply", "--ack-maintenance", "--expect-database", "wrong"]
        )
        == 2
    )
    assert (
        migration.main(
            [
                "--db-url-env",
                "PUBLICATION_TEST_URL",
                "--apply",
                "--ack-maintenance",
                "--expect-database",
                isolated_schema.url.database,
            ]
        )
        == 0
    )
    monkeypatch.setenv("PUBLICATION_TEST_URL", "malformed-CONFIDENTIAL")
    assert migration.main(["--db-url-env", "PUBLICATION_TEST_URL"]) == 3
    assert "CONFIDENTIAL" not in capsys.readouterr().out
    absent = tmp_path / "absent.sqlite"
    monkeypatch.setenv("PUBLICATION_TEST_URL", "sqlite:///" + absent.as_posix())
    assert migration.main(["--db-url-env", "PUBLICATION_TEST_URL"]) == 2
    assert not absent.exists()


def test_fresh_mysql_creation_and_repeat(isolated_database):
    from app.db.session import engine as base

    if base.dialect.name != "mysql":
        pytest.skip("Isolated MySQL mode required")
    name = "fecify_test_publish_" + uuid4().hex
    admin = create_engine(base.url.set(database=None))
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4")
    admin.dispose()
    engine = create_engine(base.url.set(database=name))
    try:
        migration.metadata.create_all(engine, tables=migration.BASELINE)
        assert not inspect(engine).has_table(migration.REVIEW.name)
        assert migration.migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
        assert migration.migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
        cols = {c["name"]: c for c in inspect(engine).get_columns(migration.REVIEW.name)}
        assert isinstance(cols["evidence_json"]["type"], LONGTEXT)
        assert inspect(engine).get_table_options(migration.EVENT.name)["mysql_engine"].lower() == "innodb"
    finally:
        engine.dispose()  # Keep unique database for inspection; never drop application DBs.
