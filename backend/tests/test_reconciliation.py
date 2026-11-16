"""Operator reconciliation tests: conftest selects only isolated databases."""
import copy
import json
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.db.session import SessionLocal
from app.models import Order, OrderRefund, RefundReconciliationReceipt
from app.services.reconciliation import reconcile_legacy_refunds, reconciliation_snapshot
from app.services.refunds import require_reconciled_order


@pytest.fixture
def ledger():
    with SessionLocal() as db:
        order = Order(shop_id=1, order_number="RECON-" + uuid4().hex,
                      total_amount=Decimal("100"), paid_amount=Decimal("100"),
                      refunded_amount=Decimal("50"), payment_status=3,
                      fulfillment_status=1, status=6)
        db.add(order)
        db.flush()
        rows = [OrderRefund(shop_id=1, order_id=order.id, refund_number=prefix + uuid4().hex,
                            amount=Decimal(amount), status=status)
                for prefix, amount, status in [("OLD-", "30", 2), ("OLD-", "20", 3),
                                               ("V2-REFUND-", "10", 2), ("V2-REFUND-", "15", 1)]]
        db.add_all(rows)
        db.commit()
        kwargs = dict(order_id=order.id, shop_id=1,
                      expected_state=reconciliation_snapshot(order, rows),
                      legacy_outcomes=[dict(id=r.id, refund_number=r.refund_number,
                                            amount=str(r.amount), status=r.status,
                                            evidence_reference="provider-case-" + str(r.id)) for r in rows[:2]],
                      operator="finance-admin", evidence_reference="case-2026-verified")
        yield db, order, rows, kwargs
        db.rollback()


def test_reconcile_and_repeat(ledger):
    db, order, rows, kwargs = ledger
    with pytest.raises(HTTPException):
        require_reconciled_order(db, order.id)
    receipt = reconcile_legacy_refunds(db, **kwargs)
    assert order.paid_amount == Decimal("100")
    assert order.refunded_amount == Decimal("40")
    assert [r.status for r in rows] == [2, 3, 2, 1]
    assert rows[0].refund_number.startswith("OLD-")
    assert json.loads(receipt.before_json)["refunded_amount"] == "50.00"
    assert json.loads(receipt.after_json)["refunded_amount"] == "40.00"
    db.commit()
    require_reconciled_order(db, order.id)
    assert reconcile_legacy_refunds(db, **kwargs).plan_hash == receipt.plan_hash
    different = copy.deepcopy(kwargs)
    different["operator"] = "other-admin"
    with pytest.raises(HTTPException, match="Conflicting"):
        reconcile_legacy_refunds(db, **different)
    assert db.scalar(select(RefundReconciliationReceipt).where(
        RefundReconciliationReceipt.order_id == order.id)).plan_hash == receipt.plan_hash


@pytest.mark.parametrize("mutation", [
    "missing", "duplicate", "extra", "pending", "float", "no-evidence", "stale", "wrong-shop", "overpaid"])
def test_invalid_plans_rollback(ledger, mutation):
    db, order, rows, kwargs = ledger
    plan = copy.deepcopy(kwargs)
    if mutation == "missing":
        plan["legacy_outcomes"].pop()
    elif mutation == "duplicate":
        plan["legacy_outcomes"].append(plan["legacy_outcomes"][0])
    elif mutation == "extra":
        plan["legacy_outcomes"].append(dict(id=rows[2].id, refund_number=rows[2].refund_number,
                                            amount="10", status=2, evidence_reference="case"))
    elif mutation == "pending":
        plan["legacy_outcomes"][0]["status"] = 1
    elif mutation == "float":
        plan["legacy_outcomes"][0]["amount"] = 30.0
    elif mutation == "no-evidence":
        plan["legacy_outcomes"][0]["evidence_reference"] = " "
    elif mutation == "stale":
        plan["expected_state"]["paid_amount"] = "99.00"
    elif mutation == "wrong-shop":
        plan["shop_id"] = 99999
    elif mutation == "overpaid":
        # 80 succeeded legacy +10 V2 success +15 pending exceeds paid.
        plan["legacy_outcomes"][0]["amount"] = "80.00"
    with pytest.raises(HTTPException):
        reconcile_legacy_refunds(db, **plan)
    db.refresh(order)
    for row in rows:
        db.refresh(row)
    assert order.refunded_amount == Decimal("50")
    assert rows[0].amount == Decimal("30")
    assert db.get(RefundReconciliationReceipt, order.id) is None


def test_unmigrated_schema_stays_frozen(ledger, monkeypatch):
    db, order, rows, kwargs = ledger
    class OldSchema:
        def has_table(self, name):
            return False
    monkeypatch.setattr("app.services.refunds.inspect", lambda connection: OldSchema())
    with pytest.raises(HTTPException) as error:
        require_reconciled_order(db, order.id)
    assert error.value.status_code == 409
    monkeypatch.setattr("app.services.reconciliation.inspect", lambda connection: OldSchema())
    with pytest.raises(HTTPException, match="migration"):
        reconcile_legacy_refunds(db, **kwargs)
    assert order.refunded_amount == Decimal("50")


@pytest.mark.parametrize("outcome,total", [(2, "40"), (3, "10")])
def test_processing_legacy_resolved_only_by_verified_terminal_plan(ledger, outcome, total):
    db, order, rows, kwargs = ledger
    rows[0].status = 1
    db.commit()
    kwargs["expected_state"] = reconciliation_snapshot(order, rows)
    kwargs["legacy_outcomes"][0]["status"] = outcome
    reconcile_legacy_refunds(db, **kwargs)
    assert order.refunded_amount == Decimal(total)
    assert rows[0].status == outcome
    assert order.paid_amount == Decimal("100")


@pytest.mark.parametrize("field,value", [("amount", Decimal("29")), ("status", 3), ("refund_number", "changed-legacy")])
def test_receipt_drift_refreezes(ledger, field, value):
    db, order, rows, kwargs = ledger
    reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    setattr(rows[0], field, value)
    db.commit()
    with pytest.raises(HTTPException):
        require_reconciled_order(db, order.id)


def test_new_legacy_row_refreezes(ledger):
    db, order, rows, kwargs = ledger
    reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    db.add(OrderRefund(shop_id=1, order_id=order.id, refund_number="OLD-" + uuid4().hex,
                       amount=Decimal("1"), status=3))
    db.commit()
    with pytest.raises(HTTPException):
        require_reconciled_order(db, order.id)


def test_later_v2_success_does_not_invalidate_receipt(ledger):
    db, order, rows, kwargs = ledger
    receipt = reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    rows[3].status = 2
    order.refunded_amount += rows[3].amount
    db.commit()
    require_reconciled_order(db, order.id)
    assert reconcile_legacy_refunds(db, **kwargs).plan_hash == receipt.plan_hash


def test_removed_or_renamed_all_legacy_refreezes(ledger):
    db, order, rows, kwargs = ledger
    reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    for row in rows[:2]:
        row.refund_number = "V2-REFUND-renamed-" + uuid4().hex
    db.commit()
    with pytest.raises(HTTPException):
        require_reconciled_order(db, order.id)


@pytest.mark.parametrize("paid,total", [("0", "100"), ("101", "100"), ("20", "100")])
def test_inconsistent_paid_amount_rejected(ledger, paid, total):
    db, order, rows, kwargs = ledger
    order.paid_amount = Decimal(paid)
    order.total_amount = Decimal(total)
    db.commit()
    kwargs["expected_state"] = reconciliation_snapshot(order, rows)
    with pytest.raises(HTTPException):
        reconcile_legacy_refunds(db, **kwargs)
    assert order.paid_amount == Decimal(paid)
    assert db.get(RefundReconciliationReceipt, order.id) is None


@pytest.mark.parametrize("field,value", [("refunded_amount", Decimal("41")), ("paid_amount", Decimal("99"))])
def test_financial_drift_refreezes(ledger, field, value):
    db, order, rows, kwargs = ledger
    reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    setattr(order, field, value)
    db.commit()
    with pytest.raises(HTTPException):
        require_reconciled_order(db, order.id)


@pytest.mark.parametrize("conflict", [False, True])
def test_mysql_concurrent_reconciliation(ledger, conflict):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    db, order, rows, kwargs = ledger
    if db.get_bind().dialect.name != "mysql":
        pytest.skip("Requires explicitly isolated MySQL test database")
    db.rollback()
    barrier = Barrier(2)
    plans = [copy.deepcopy(kwargs), copy.deepcopy(kwargs)]
    if conflict:
        plans[1]["operator"] = "different-operator"
    def apply(plan):
        with SessionLocal() as session:
            # Establish an RR snapshot before both workers contend for the order lock.
            session.scalar(select(RefundReconciliationReceipt.order_id).where(
                RefundReconciliationReceipt.order_id == plan["order_id"]))
            barrier.wait(timeout=10)
            try:
                receipt = reconcile_legacy_refunds(session, **plan)
                result = receipt.plan_hash
                session.commit()
                return result
            except HTTPException as error:
                assert error.status_code == 409
                return "conflict"
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(apply, plans))
    assert results.count("conflict") == (1 if conflict else 0)
    if not conflict:
        assert results[0] == results[1]
    db.expire_all()
    assert len(list(db.scalars(select(RefundReconciliationReceipt).where(
        RefundReconciliationReceipt.order_id == kwargs["order_id"])))) == 1


@pytest.mark.parametrize("column,payload", [("plan_json", "[]"), ("after_json", "[]"),
                                           ("after_json", '{"refunds":[{"refund_number":null}]}')])
def test_malformed_receipt_freezes(ledger, column, payload):
    from sqlalchemy import update
    db, order, rows, kwargs = ledger
    reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    # Simulate out-of-band corruption; normal ORM writes are forbidden.
    db.execute(update(RefundReconciliationReceipt).where(
        RefundReconciliationReceipt.order_id == order.id).values({column: payload}))
    db.commit()
    with pytest.raises(HTTPException) as error:
        require_reconciled_order(db, order.id)
    assert error.value.status_code == 409


def test_receipt_immutable(ledger):
    db, order, rows, kwargs = ledger
    receipt = reconcile_legacy_refunds(db, **kwargs)
    db.commit()
    receipt.operator = "replacement"
    with pytest.raises(ValueError, match="immutable"):
        db.flush()
    db.rollback()


def test_cli_snapshot_and_dry_run_are_isolated(ledger, monkeypatch, tmp_path, capsys, request):
    from app.services.reconciliation import _cli
    db, order, rows, kwargs = ledger
    url = db.get_bind().url
    if url.get_backend_name() == "mysql":
        from sqlalchemy import create_engine
        from sqlalchemy.orm import Session

        from app.db.migration_audit import migrate
        from app.db.session import Base
        from app.models import Shop

        # Never migrate the shared financial fixture: earlier tests intentionally corrupt it.
        name = "fecify_test_recon_cli_" + uuid4().hex
        admin = create_engine(url.set(database=None))
        with admin.connect() as connection:
            connection.exec_driver_sql(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4")
        admin.dispose()
        url = url.set(database=name)
        isolated_engine = create_engine(url)
        Base.metadata.create_all(isolated_engine)
        migrate(isolated_engine, acknowledge_maintenance=True, resume_partial=True)
        db = Session(isolated_engine)
        request.addfinalizer(isolated_engine.dispose)
        request.addfinalizer(db.close)
        db.add(Shop(id=1, name="Isolated reconciliation CLI"))
        db.flush()
        order = Order(shop_id=1, order_number="CLI-" + uuid4().hex, total_amount=Decimal("100"),
                      paid_amount=Decimal("100"), refunded_amount=Decimal("50"), payment_status=3,
                      fulfillment_status=1, status=6)
        db.add(order)
        db.flush()
        rows = [OrderRefund(shop_id=1, order_id=order.id, refund_number="OLD-" + uuid4().hex,
                            amount=Decimal("50"), status=1)]
        db.add_all(rows)
        db.commit()
        kwargs = dict(order_id=order.id, shop_id=1, expected_state=reconciliation_snapshot(order, rows),
                      legacy_outcomes=[dict(id=rows[0].id, refund_number=rows[0].refund_number,
                                            amount="50.00", status=3, evidence_reference="verified-cli-case")],
                      operator="finance-admin", evidence_reference="isolated-cli-test")
    monkeypatch.setenv("RECON_TEST_URL", url.render_as_string(hide_password=False))
    base = ["reconciliation", "--database-url-env", "RECON_TEST_URL",
            "--expect-database", url.database, "--shop-id", "1", "--order-id", str(order.id)]
    monkeypatch.setattr("sys.argv", base + ["--snapshot"])
    assert _cli() == 0
    assert json.loads(capsys.readouterr().out) == kwargs["expected_state"]
    # Fresh interpreter exercises import ordering, unlike the in-process helper.
    import subprocess
    import sys
    output = tmp_path / "cli-output.json"
    with output.open("w", encoding="utf-8") as stream:
        result = subprocess.run([sys.executable, "-m", "app.services.reconciliation"] + base[1:] + ["--snapshot"],
                                stdout=stream, stderr=stream, timeout=20)
    assert result.returncode == 0, output.read_text(encoding="utf-8")
    assert json.loads(output.read_text(encoding="utf-8")) == kwargs["expected_state"]
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps({k: kwargs[k] for k in ("expected_state", "legacy_outcomes")}), encoding="utf-8")
    monkeypatch.setattr("sys.argv", base + ["--plan", str(plan), "--operator", kwargs["operator"],
                                         "--evidence-reference", kwargs["evidence_reference"]])
    assert _cli() == 0
    assert json.loads(capsys.readouterr().out)["mode"] == "validated-rolled-back"
    db.expire_all()
    assert db.get(RefundReconciliationReceipt, order.id) is None
    assert order.refunded_amount == Decimal("50")
    valid = base + ["--plan", str(plan), "--operator", kwargs["operator"],
                    "--evidence-reference", kwargs["evidence_reference"]]
    wrong_database = valid.copy()
    wrong_database[wrong_database.index("--expect-database") + 1] = "not-the-confirmed-database"
    monkeypatch.setattr("sys.argv", wrong_database)
    assert _cli() == 2
    capsys.readouterr()
    monkeypatch.setattr("sys.argv", valid + ["--apply", "--confirm-apply", "1:wrong"])
    assert _cli() == 2
    capsys.readouterr()
    db.rollback()
    assert db.get(RefundReconciliationReceipt, kwargs["order_id"]) is None
    if url.get_backend_name() == "mysql":
        db.rollback()
        monkeypatch.setattr("sys.argv", valid + ["--apply", "--confirm-apply", f"1:{kwargs['order_id']}"])
        assert _cli() == 0
        assert json.loads(capsys.readouterr().out)["mode"] == "applied"
        db.expire_all()
        assert db.get(RefundReconciliationReceipt, kwargs["order_id"]) is not None


def test_success_can_be_explicitly_corrected_to_failed(ledger):
    db, order, rows, kwargs = ledger
    kwargs["legacy_outcomes"][0]["status"] = 3
    reconcile_legacy_refunds(db, **kwargs)
    assert order.refunded_amount == Decimal("10")
    assert rows[0].status == 3
    db.rollback()
    assert order.refunded_amount == Decimal("50")
    assert db.get(RefundReconciliationReceipt, order.id) is None
