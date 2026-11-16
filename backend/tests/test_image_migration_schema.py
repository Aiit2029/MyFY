"""Schema checks against newly created test databases only."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import BigInteger, create_engine, inspect, select, text
from sqlalchemy.dialects.mysql import BIGINT, LONGTEXT, MEDIUMTEXT, TEXT, TINYTEXT
from sqlalchemy.exc import DBAPIError

from app.db.image_migration_schema import (
    IMAGE,
    MigrationBlocked,
    audit,
    main,
    metadata,
    migrate,
    product,
    readonly_connection,
    shop,
)
from app.db.product_import_migration import _type_ok


@pytest.fixture
def engine(tmp_path):
    engine = create_engine("sqlite:///" + (tmp_path / "image.sqlite").as_posix())
    metadata.create_all(engine, tables=[shop, product])
    yield engine
    engine.dispose()


def test_readonly_audit(engine):
    with readonly_connection(engine) as conn:
        assert audit(conn)["status"] == "migration_required"
        with pytest.raises(DBAPIError):
            conn.execute(text("CREATE TABLE forbidden (id INTEGER)"))
    assert not inspect(engine).has_table(IMAGE.name)
    assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"


def test_apply_repeat_preserves_rows(engine):
    with pytest.raises(MigrationBlocked):
        migrate(engine)
    migrate(engine, acknowledge_maintenance=True)
    with engine.begin() as conn:
        conn.execute(shop.insert().values(id=1))
        conn.execute(product.insert().values(id=1))
        conn.execute(
            IMAGE.insert().values(
                product_id=1,
                shop_id=1,
                source_digest="a" * 64,
                state_json='{"retained":true}',
                updated_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
    assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    with engine.connect() as conn:
        assert conn.scalar(select(IMAGE.c.state_json)) == '{"retained":true}'


def test_incompatible_columns_block(engine):
    migrate(engine, acknowledge_maintenance=True)
    with engine.begin() as conn:
        conn.exec_driver_sql("ALTER TABLE product_image_migration ADD COLUMN extra TEXT")
    with pytest.raises(MigrationBlocked, match="unexpected receipt columns"):
        migrate(engine, acknowledge_maintenance=True)


def test_missing_foreign_keys_block(engine):
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE product_image_migration (product_id BIGINT NOT NULL PRIMARY KEY, "
            "shop_id BIGINT NOT NULL, source_digest VARCHAR(64) NOT NULL, state_json TEXT NOT NULL, "
            "updated_at DATETIME NOT NULL)"
        )
    with pytest.raises(MigrationBlocked, match="missing foreign key"):
        migrate(engine, acknowledge_maintenance=True)


def test_mysql_type_boundaries():
    assert not _type_ok(BIGINT(unsigned=True), BigInteger(), "mysql")
    assert _type_ok(LONGTEXT(), IMAGE.c.state_json.type, "mysql")
    for incompatible in (TEXT(), MEDIUMTEXT(), TINYTEXT()):
        assert not _type_ok(incompatible, IMAGE.c.state_json.type, "mysql")


def test_cli_explicit_confirmation_and_sanitization(engine, monkeypatch, capsys, tmp_path):
    with pytest.raises(SystemExit):
        main([])
    monkeypatch.setenv("IMAGE_SCHEMA_URL", str(engine.url))
    assert main(["--db-url-env", "IMAGE_SCHEMA_URL"]) == 2
    assert not inspect(engine).has_table(IMAGE.name)
    assert main(["--db-url-env", "IMAGE_SCHEMA_URL", "--apply", "--ack-maintenance", "--expect-database", "wrong"]) == 2
    assert (
        main(
            [
                "--db-url-env",
                "IMAGE_SCHEMA_URL",
                "--apply",
                "--ack-maintenance",
                "--expect-database",
                engine.url.database,
            ]
        )
        == 0
    )
    monkeypatch.setenv("IMAGE_SCHEMA_URL", "malformed-SUPERSECRET")
    assert main(["--db-url-env", "IMAGE_SCHEMA_URL"]) == 3
    assert "SUPERSECRET" not in capsys.readouterr().out
    missing = tmp_path / "never.sqlite"
    assert main(["--db-url", "sqlite:///" + missing.as_posix()]) == 2
    assert not missing.exists()


def test_optional_mysql_fresh_schema(isolated_database):
    from app.db.session import engine as base

    if base.dialect.name != "mysql":
        pytest.skip("optional MySQL fixture disabled")
    name = "fecify_test_image_" + uuid4().hex
    admin = create_engine(base.url.set(database=None))
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4")
    admin.dispose()
    engine = create_engine(base.url.set(database=name))
    try:
        metadata.create_all(engine, tables=[shop, product])
        assert not inspect(engine).has_table(IMAGE.name)
        with readonly_connection(engine) as conn:
            assert audit(conn)["status"] == "migration_required"
        assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
        assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
        columns = {c["name"]: c for c in inspect(engine).get_columns(IMAGE.name)}
        assert isinstance(columns["state_json"]["type"], LONGTEXT)
        assert inspect(engine).get_table_options(IMAGE.name)["mysql_engine"].lower() == "innodb"
    finally:
        engine.dispose()  # Retained UUID test DB; never DROP.
