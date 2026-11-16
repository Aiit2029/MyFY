"""Fresh disposable engines only; never read a business DB or default .env."""

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import DBAPIError

from app.db.migration_audit import (
    BASELINE,
    VERSION,
    MigrationBlocked,
    audit,
    main,
    metadata,
    migrate,
    orders,
    readonly_connection,
    refunds,
    sequence,
    shop,
    versions,
)


@pytest.fixture
def db_engine(tmp_path):
    engine = create_engine("sqlite:///" + (tmp_path / "audit.sqlite").as_posix())
    metadata.create_all(engine, tables=list(BASELINE))
    with engine.begin() as conn:
        conn.execute(shop.insert().values(id=1))
        conn.execute(
            orders.insert().values(
                id=1,
                shop_id=1,
                order_number="legacy-order-1",
                payment_status=2,
                fulfillment_status=1,
                status=2,
                currency="USD",
                total_amount="100.00",
                paid_amount="100.00",
                refunded_amount="0.00",
            )
        )
    yield engine
    engine.dispose()


def test_default_audit_never_creates_support_tables(db_engine):
    before = inspect(db_engine).get_table_names()
    with readonly_connection(db_engine) as conn:
        result = audit(conn)
        with pytest.raises(DBAPIError):
            conn.execute(text("CREATE TABLE forbidden (id INTEGER)"))
    assert result["status"] == "migration_required"
    assert inspect(db_engine).get_table_names() == before


def test_migration_repeat_verified_version(db_engine):
    with pytest.raises(MigrationBlocked, match="maintenance"):
        migrate(db_engine)
    assert migrate(db_engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    assert migrate(db_engine, acknowledge_maintenance=True)["status"] == "schema_verified"
    with db_engine.connect() as conn:
        assert conn.execute(versions.select()).one().version == VERSION


def test_partial_requires_explicit_resume(db_engine):
    sequence.create(db_engine)
    with pytest.raises(MigrationBlocked, match="resume-partial"):
        migrate(db_engine, acknowledge_maintenance=True)
    assert migrate(db_engine, acknowledge_maintenance=True, resume_partial=True)["version_recorded"]


def test_unknown_version_is_blocked(db_engine):
    migrate(db_engine, acknowledge_maintenance=True)
    with db_engine.begin() as conn:
        conn.execute(versions.update().values(checksum="unknown"))
    with pytest.raises(MigrationBlocked, match="unknown migration"):
        migrate(db_engine, acknowledge_maintenance=True)


def test_early_nonempty_schema_is_not_upgraded(tmp_path):
    engine = create_engine("sqlite:///" + (tmp_path / "early.sqlite").as_posix())
    with engine.begin() as conn:
        conn.exec_driver_sql('CREATE TABLE "order" (id BIGINT PRIMARY KEY, total_amount NUMERIC(12,2))')
        conn.exec_driver_sql('INSERT INTO "order" VALUES (1, 123.45)')
    with pytest.raises(MigrationBlocked, match="paid_amount"):
        migrate(engine, acknowledge_maintenance=True)
    assert inspect(engine).get_table_names() == ["order"]
    engine.dispose()


def test_wrong_financial_type_blocks_without_ddl(db_engine):
    with db_engine.begin() as conn:
        conn.exec_driver_sql('ALTER TABLE "order" RENAME COLUMN paid_amount TO unsupported_paid_amount')
        conn.exec_driver_sql("ALTER TABLE \"order\" ADD COLUMN paid_amount VARCHAR(64) NOT NULL DEFAULT '0'")
    with pytest.raises(MigrationBlocked, match="unsupported type"):
        migrate(db_engine, acknowledge_maintenance=True)
    assert not inspect(db_engine).has_table(versions.name)


def test_legacy_status_is_never_assumed_success(db_engine):
    from datetime import UTC, datetime

    with db_engine.begin() as conn:
        conn.execute(
            refunds.insert().values(
                id=1,
                order_id=1,
                shop_id=1,
                refund_number="legacy-1",
                amount="10.00",
                status=2,
                created_at=datetime.now(UTC).replace(tzinfo=None),
                updated_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
    result = migrate(db_engine, acknowledge_maintenance=True)
    assert result["status"] == "review_required"
    assert result["legacy_refunds"][0]["resolution"].startswith("requires_explicit")
    assert result["legacy_refunds"][0]["recorded_status"] == 2


def test_reserved_namespace_without_sequence_blocks(db_engine):
    from datetime import UTC, datetime

    with db_engine.begin() as conn:
        conn.execute(
            refunds.insert().values(
                id=1,
                order_id=1,
                shop_id=1,
                refund_number="V2-REFUND-00000000000000000001",
                amount="1.00",
                status=1,
                created_at=datetime.now(UTC).replace(tzinfo=None),
                updated_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )
    with pytest.raises(MigrationBlocked, match="sequence behind"):
        migrate(db_engine, acknowledge_maintenance=True)
    assert not inspect(db_engine).has_table(sequence.name)


def test_cli_requires_explicit_target_and_wont_create_sqlite(tmp_path):
    with pytest.raises(SystemExit):
        main([])
    missing = tmp_path / "never-created.sqlite"
    with pytest.raises(SystemExit):
        main(["--db-url", "sqlite:///" + missing.as_posix()])
    assert not missing.exists()


def test_cli_default_readonly(db_engine, capsys):
    assert main(["--db-url", str(db_engine.url)]) == 2
    assert "migration_required" in capsys.readouterr().out
    assert not inspect(db_engine).has_table(versions.name)


def test_incompatible_partial_table_is_not_adopted(db_engine):
    with db_engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE document_sequence (kind VARCHAR(16) PRIMARY KEY, value TEXT NOT NULL)")
    with pytest.raises(MigrationBlocked, match="unsupported type"):
        migrate(db_engine, acknowledge_maintenance=True, resume_partial=True)
    assert not inspect(db_engine).has_table(versions.name)


def test_interrupted_ddl_never_records_verified_version(db_engine, monkeypatch):
    from app.db.migration_audit import receipts

    original = receipts.create

    def interrupted(*args, **kwargs):
        raise RuntimeError("simulated DDL interruption")

    monkeypatch.setattr(receipts, "create", interrupted)
    with pytest.raises(RuntimeError, match="interruption"):
        migrate(db_engine, acknowledge_maintenance=True)
    assert inspect(db_engine).has_table(sequence.name)
    assert not inspect(db_engine).has_table(versions.name)
    monkeypatch.setattr(receipts, "create", original)
    assert migrate(db_engine, acknowledge_maintenance=True, resume_partial=True)["version_recorded"]


def test_invalid_status_is_a_blocker(db_engine):
    with db_engine.begin() as conn:
        conn.execute(orders.update().values(payment_status=99))
    with db_engine.connect() as conn:
        assert audit(conn)["status"] == "blocked"


@pytest.mark.parametrize("legacy", [False, True])
def test_ledger_discrepancies_never_infer_outcomes(db_engine, legacy):
    from datetime import UTC, datetime

    now = datetime.now(UTC).replace(tzinfo=None)
    migrate(db_engine, acknowledge_maintenance=True)
    with db_engine.begin() as conn:
        conn.execute(sequence.insert().values(kind="REFUND", value=1))
        conn.execute(orders.update().values(refunded_amount="10.00"))
        conn.execute(
            refunds.insert().values(
                id=1,
                order_id=1,
                shop_id=1,
                refund_number="legacy-pending" if legacy else "V2-REFUND-00000000000000000001",
                amount="10.00",
                status=1,
                created_at=now,
                updated_at=now,
            )
        )
    with readonly_connection(db_engine) as conn:
        result = audit(conn)
    discrepancy = result["ledger_discrepancies"][0]
    assert discrepancy["pending_reservations"] == "10.00"
    assert discrepancy["recorded_succeeded"] == "0"
    assert discrepancy["external_success_verified"] is False
    assert "stored_refunded_differs_from_recorded_successes" in discrepancy["reasons"]
    if legacy:
        assert result["status"] == "review_required"
        assert "legacy_pending_outcome_and_prior_accounting_ambiguous" in discrepancy["reasons"]
        assert result["blockers"] == []
    else:
        assert result["status"] == "blocked"
        assert "ledger discrepancy: order 1" in result["blockers"]


def test_optional_mysql_fresh_fixture(isolated_database):
    """Uses only conftest's UUID-created DB when FECIFY_TEST_MYSQL=1."""
    from app.db.session import engine

    if engine.dialect.name != "mysql":
        pytest.skip("opt-in isolated MySQL fixture not enabled")
    assert engine.url.database.startswith("fecify_test_")
    from uuid import uuid4

    database = "fecify_test_migration_" + uuid4().hex
    admin = create_engine(engine.url.set(database=None))
    with admin.connect() as conn:
        conn.exec_driver_sql(f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4")
    admin.dispose()
    isolated = create_engine(engine.url.set(database=database))
    try:
        for table in BASELINE:
            table.dialect_options["mysql"]["engine"] = "InnoDB"
        metadata.create_all(isolated, tables=list(BASELINE))
        assert not inspect(isolated).has_table(sequence.name)
        result = migrate(isolated, acknowledge_maintenance=True)
        assert result["version_recorded"]
        assert migrate(isolated, acknowledge_maintenance=True)["version_recorded"]
    finally:
        isolated.dispose()  # retained isolated schema; never DROP
