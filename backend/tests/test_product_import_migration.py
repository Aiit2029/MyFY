import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import DBAPIError

from app.db.product_import_migration import (
    BATCH,
    MigrationBlocked,
    audit,
    main,
    metadata,
    migrate,
    product,
    readonly_connection,
    shop,
)


@pytest.fixture
def engine(tmp_path):
    e = create_engine("sqlite:///" + (tmp_path / "import.sqlite").as_posix())
    metadata.create_all(e, tables=[shop, product])
    with e.begin() as c:
        c.execute(shop.insert().values(id=1))
        c.execute(product.insert().values(id=1))
    yield e
    e.dispose()


def test_readonly_and_missing(engine):
    with readonly_connection(engine) as c:
        assert audit(c)["status"] == "migration_required"
        with pytest.raises(DBAPIError):
            c.execute(text("CREATE TABLE bad (id INTEGER)"))
    assert not inspect(engine).has_table(BATCH.name)


def test_apply_repeat(engine):
    with pytest.raises(MigrationBlocked):
        migrate(engine)
    assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    assert migrate(engine, acknowledge_maintenance=True)["status"] == "schema_verified"


def test_wrong_fk_blocks(engine):
    with engine.begin() as c:
        c.exec_driver_sql(
            "CREATE TABLE product_import_batch ("
            "shop_id INTEGER NOT NULL, source_store VARCHAR(64) NOT NULL, "
            "file_digest VARCHAR(64) NOT NULL, confirmation_digest VARCHAR(64) NOT NULL, "
            "account_id INTEGER NOT NULL, currency VARCHAR(3) NOT NULL, "
            "result_json TEXT NOT NULL, created_at DATETIME NOT NULL, "
            "PRIMARY KEY(shop_id,source_store,file_digest))"
        )
    with pytest.raises(MigrationBlocked, match="missing foreign key"):
        migrate(engine, acknowledge_maintenance=True)


def test_early_schema_blocks(tmp_path):
    e = create_engine("sqlite:///" + (tmp_path / "early.sqlite").as_posix())
    with e.begin() as c:
        c.exec_driver_sql("CREATE TABLE shop (id INTEGER PRIMARY KEY)")
        c.exec_driver_sql("CREATE TABLE product (id INTEGER PRIMARY KEY)")
    # Missing baseline foreign keys is an unsupported early schema.
    assert audit(e)["status"] == "blocked"
    e.dispose()


def test_cli_explicit_target(tmp_path):
    with pytest.raises(SystemExit):
        main([])
    missing = tmp_path / "none.sqlite"
    with pytest.raises(SystemExit):
        main(["--db-url", "sqlite:///" + missing.as_posix()])
    assert not missing.exists()


def test_optional_mysql_fixture(isolated_database):
    from uuid import uuid4

    from app.db.session import engine as base
    if base.dialect.name != "mysql":
        pytest.skip()
    database = "fecify_test_import_" + uuid4().hex
    admin = create_engine(base.url.set(database=None))
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4")
    admin.dispose()
    e = create_engine(base.url.set(database=database))
    try:
        metadata.create_all(e, tables=[shop, product])
        assert not inspect(e).has_table(BATCH.name)
        assert migrate(e, acknowledge_maintenance=True)["status"] == "schema_verified"
        assert migrate(e, acknowledge_maintenance=True)["status"] == "schema_verified"
        cols = {c["name"]: str(c["type"]).upper() for c in inspect(e).get_columns(BATCH.name)}
        assert cols["result_json"] == "LONGTEXT"
    finally:
        e.dispose()
