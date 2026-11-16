"""Explicit operator-only legacy repair. No HTTP route, gateway call or commit.

Call ``reconciliation_snapshot`` to prepare an expected state, independently
verify every legacy outcome, then call ``reconcile_legacy_refunds`` in a dedicated
Session and commit on success. Failures roll back the entire Session transaction.
Evidence references must be identifiers, not credentials or raw payment payloads.
"""
def _cli():
    """Standalone module entry point configures isolation before importing the app."""
    import argparse
    import json
    import os
    import sys
    from pathlib import Path

    parser = argparse.ArgumentParser(description="Local-only verified legacy refund reconciliation")
    parser.add_argument("--database-url-env", required=True, help="Environment variable containing explicit DB URL")
    parser.add_argument("--expect-database", required=True, help="Exact URL database component confirmation")
    parser.add_argument("--order-id", required=True, type=int)
    parser.add_argument("--shop-id", required=True, type=int)
    parser.add_argument("--snapshot", action="store_true", help="Print expected_state only; do not infer outcomes")
    parser.add_argument("--plan", help="JSON object with expected_state and legacy_outcomes")
    parser.add_argument("--operator")
    parser.add_argument("--evidence-reference")
    parser.add_argument("--apply", action="store_true", help="Commit; default validates then rolls back")
    parser.add_argument("--confirm-apply", help="Must equal shop_id:order_id")
    args = parser.parse_args()
    try:
        from sqlalchemy import create_engine, select
        from sqlalchemy.engine import make_url
        from sqlalchemy.orm import Session

        raw = os.environ.get(args.database_url_env)
        if not raw:
            raise ValueError("Explicit database URL environment variable is empty")
        url = make_url(raw)
        if not url.database or url.database != args.expect_database:
            raise ValueError("Database confirmation mismatch")
        if args.apply and (args.snapshot or url.get_backend_name() != "mysql"
                           or args.confirm_apply != f"{args.shop_id}:{args.order_id}"):
            raise ValueError("Apply requires MySQL, a plan, and exact shop:order confirmation")
        os.environ["DATABASE_URL"] = raw
        os.environ["DEBUG"] = "false"
        from app.models.entities import Order, OrderRefund
        from app.services.reconciliation import reconcile_legacy_refunds, reconciliation_snapshot

        engine = create_engine(url)
        try:
            with Session(engine) as db:
                if args.snapshot:
                    order = db.scalar(select(Order).where(Order.id == args.order_id, Order.shop_id == args.shop_id)
                                      .with_for_update())
                    if order is None:
                        raise ValueError("Order/shop not found")
                    rows = list(db.scalars(select(OrderRefund).where(OrderRefund.order_id == args.order_id)
                                           .order_by(OrderRefund.id).with_for_update()))
                    print(json.dumps(reconciliation_snapshot(order, rows), indent=2))
                    db.rollback()
                else:
                    from app.db.migration_audit import inspect_schema

                    schema = inspect_schema(db.connection())
                    missing = set(schema.get("missing_additions", []))
                    # SQLite is only a local dry-run/test lane; MySQL must have completed migration.
                    if (schema["blockers"] or "refund_reconciliation_receipts" in missing
                            or (url.get_backend_name() == "mysql"
                                and (missing or not schema.get("version_recorded")))):
                        raise ValueError("Verified transactional migrated schema is required")
                    if not args.plan:
                        raise ValueError("--plan is required unless --snapshot is selected")
                    plan = json.loads(Path(args.plan).read_text(encoding="utf-8"))
                    if set(plan) != {"expected_state", "legacy_outcomes"}:
                        raise ValueError("Plan must contain only expected_state and legacy_outcomes")
                    receipt = reconcile_legacy_refunds(db, order_id=args.order_id, shop_id=args.shop_id,
                        expected_state=plan["expected_state"], legacy_outcomes=plan["legacy_outcomes"],
                        operator=args.operator, evidence_reference=args.evidence_reference)
                    result = {"mode": "applied" if args.apply else "validated-rolled-back",
                              "order_id": receipt.order_id, "plan_hash": receipt.plan_hash,
                              "before": json.loads(receipt.before_json), "after": json.loads(receipt.after_json)}
                    if args.apply:
                        db.commit()
                    else:
                        db.rollback()
                    print(json.dumps(result, indent=2))
        finally:
            engine.dispose()
        return 0
    except Exception as exc:
        # Never print driver messages, URLs, SQL parameters or arbitrary plan content.
        from fastapi import HTTPException
        message = (exc.detail if isinstance(exc, HTTPException)
                   else "Reconciliation failed; check explicit arguments, plan and schema")
        print(json.dumps({"error": message}), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(_cli())


# Deliberately below the CLI bootstrap: no app settings/default DB import before explicit URL validation.
import hashlib  # noqa: E402
import json  # noqa: E402
from datetime import UTC, datetime  # noqa: E402
from decimal import Decimal, InvalidOperation  # noqa: E402

from fastapi import HTTPException  # noqa: E402
from sqlalchemy import BigInteger, DateTime, ForeignKey, String, Text, event, inspect, select  # noqa: E402
from sqlalchemy.orm import Mapped, Session, mapped_column  # noqa: E402

from app.db.session import Base  # noqa: E402
from app.services.order_state import derive_status  # noqa: E402


class RefundReconciliationReceipt(Base):
    __tablename__ = "refund_reconciliation_receipts"
    order_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("order.id"), primary_key=True)
    shop_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("shop.id"), nullable=False)
    plan_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    operator: Mapped[str] = mapped_column(String(255), nullable=False)
    evidence_reference: Mapped[str] = mapped_column(Text, nullable=False)
    plan_json: Mapped[str] = mapped_column(Text, nullable=False)
    before_json: Mapped[str] = mapped_column(Text, nullable=False)
    after_json: Mapped[str] = mapped_column(Text, nullable=False)
    legacy_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=lambda: datetime.now(UTC).replace(tzinfo=None))


@event.listens_for(RefundReconciliationReceipt, "before_update")
@event.listens_for(RefundReconciliationReceipt, "before_delete")
def _immutable_receipt(mapper, connection, target):
    raise ValueError("Reconciliation receipts are immutable")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def _reject(message):
    raise HTTPException(409, message)


def _amount(value, *, positive=False):
    # Administrative evidence never accepts binary floating point or coercions.
    try:
        if isinstance(value, bool) or not isinstance(value, (str, int, Decimal)):
            raise ValueError
        result = Decimal(value)
        if not result.is_finite() or result < 0 or result > Decimal("9999999999.99"):
            raise ValueError
        if (positive and result == 0) or result != result.quantize(Decimal("0.01")):
            raise ValueError
        return result.quantize(Decimal("0.01"))
    except (ValueError, InvalidOperation):
        _reject("Invalid exact monetary amount")


def _legacy(row):
    return not row.refund_number.startswith("V2-REFUND-")


def _row(row):
    return {"id": row.id, "shop_id": row.shop_id, "order_id": row.order_id,
            "refund_number": row.refund_number, "amount": str(_amount(row.amount, positive=True)),
            "status": row.status, "gateway_refund_id": row.gateway_refund_id}


def legacy_fingerprint(rows):
    return digest([_row(row) for row in sorted(rows, key=lambda row: row.id) if _legacy(row)])


def reconciliation_snapshot(order, rows):
    """Exact financial pre-state, including all legacy and V2 refund identities."""
    return {"order_id": order.id, "shop_id": order.shop_id,
            "order_number": order.order_number, "currency": order.currency,
            "total_amount": str(_amount(order.total_amount)),
            "paid_amount": str(_amount(order.paid_amount)),
            "refunded_amount": str(_amount(order.refunded_amount)),
            "payment_status": order.payment_status, "status": order.status,
            "fulfillment_status": order.fulfillment_status,
            "refunds": [_row(row) for row in sorted(rows, key=lambda row: row.id)]}


def receipt_matches(receipt, order, rows):
    """Legacy drift freezes again; ordinary later V2 operations remain allowed."""
    try:
        plan = json.loads(receipt.plan_json)
        before = json.loads(receipt.before_json)
        after = json.loads(receipt.after_json)
        expected_legacy = {item["id"]: item for item in plan["legacy_outcomes"]}
        actual_legacy = {row.id: row for row in rows if _legacy(row)}
        verified = (set(expected_legacy) == set(actual_legacy)
                    and all(item["refund_number"] == actual_legacy[rid].refund_number
                            and item["status"] == actual_legacy[rid].status
                            and item["amount"] == str(_amount(actual_legacy[rid].amount, positive=True))
                            for rid, item in expected_legacy.items()))
        preserved = all(before[key] == after[key] for key in
                        ("order_id", "shop_id", "order_number", "paid_amount", "currency", "total_amount"))
        return (verified and preserved and before == plan["expected_state"]
                and after["order_id"] == order.id and after["shop_id"] == order.shop_id
                and after["paid_amount"] == str(_amount(order.paid_amount))
                and after["currency"] == order.currency
                and receipt.order_id == order.id and receipt.shop_id == order.shop_id
                and digest(plan) == receipt.plan_hash
                and plan["operator"] == receipt.operator
                and plan["evidence_reference"] == receipt.evidence_reference
                and receipt.legacy_fingerprint == legacy_fingerprint(rows)
                and digest([r for r in json.loads(receipt.after_json)["refunds"]
                            if not r["refund_number"].startswith("V2-REFUND-")])
                == receipt.legacy_fingerprint)
    except (TypeError, ValueError, KeyError, AttributeError, IndexError, HTTPException):
        return False


def _ledger(order, rows):
    paid = _amount(order.paid_amount)
    if paid <= 0 or paid > _amount(order.total_amount):
        _reject("Paid amount is inconsistent; payment reconstruction is outside scope")
    if order.payment_status not in (2, 3, 4):
        _reject("Order is not in a paid financial state")
    succeeded = Decimal("0.00")
    reserved = Decimal("0.00")
    for row in rows:
        if row.shop_id != order.shop_id or row.order_id != order.id:
            _reject("Refund ownership mismatch")
        amount = _amount(row.amount, positive=True)
        if row.status not in (1, 2, 3):
            _reject("Unknown refund outcome")
        if row.status == 2:
            succeeded += amount
        elif row.status == 1:
            reserved += amount
    if succeeded + reserved > paid:
        _reject("Succeeded refunds plus pending reservations exceed paid amount")
    return succeeded


def reconcile_legacy_refunds(db: Session, *, order_id: int, shop_id: int,
                             expected_state: dict, legacy_outcomes: list,
                             operator: str, evidence_reference: str):
    """Flush an atomic audited repair; caller owns commit, errors roll back.

    Each outcome must have exactly id, refund_number, amount, status (2 or 3),
    evidence_reference. Every supplied verified outcome must be terminal; existing
    processing rows are resolved only by that explicit external evidence.
    A repeat of the identical canonical plan returns the original receipt, even
    after subsequent valid V2 activity. A different plan always conflicts.
    """
    from app.models.entities import Order, OrderRefund

    try:
        if type(order_id) is not int or type(shop_id) is not int or min(order_id, shop_id) <= 0:
            _reject("Explicit positive order and shop IDs are required")
        if not isinstance(operator, str) or not operator.strip() or len(operator) > 255:
            _reject("Operator is required (maximum 255 characters)")
        if not isinstance(evidence_reference, str) or not evidence_reference.strip():
            _reject("External evidence reference is required")
        if not isinstance(expected_state, dict) or not isinstance(legacy_outcomes, list):
            _reject("Explicit expected state and complete outcome list are required")
        outcomes = []
        seen = set()
        for item in legacy_outcomes:
            fields = {"id", "refund_number", "amount", "status", "evidence_reference"}
            if not isinstance(item, dict) or set(item) != fields:
                _reject("Each legacy outcome requires identity, amount, terminal status and evidence")
            if type(item["id"]) is not int or item["id"] in seen:
                _reject("Duplicate or invalid legacy identity")
            if type(item["status"]) is not int or item["status"] not in (2, 3):
                _reject("Every legacy outcome must explicitly be success or failed")
            if (not isinstance(item["refund_number"], str)
                    or not isinstance(item["evidence_reference"], str) or not item["evidence_reference"].strip()):
                _reject("Legacy identity and evidence are required")
            seen.add(item["id"])
            outcomes.append({**item, "amount": str(_amount(item["amount"], positive=True))})
        outcomes.sort(key=lambda item: item["id"])
        plan = {"version": 1, "order_id": order_id, "shop_id": shop_id,
                "expected_state": expected_state, "legacy_outcomes": outcomes,
                "operator": operator, "evidence_reference": evidence_reference}
        plan_json = canonical(plan)
        plan_hash = digest(plan)
        with db.no_autoflush:
            order = db.scalar(select(Order).where(Order.id == order_id, Order.shop_id == shop_id)
                              .with_for_update().execution_options(populate_existing=True))
            if order is None:
                _reject("Order/shop not found")
            rows = list(db.scalars(select(OrderRefund).where(OrderRefund.order_id == order_id)
                                  .order_by(OrderRefund.id).with_for_update()
                                  .execution_options(populate_existing=True)))
            if not inspect(db.connection()).has_table(RefundReconciliationReceipt.__tablename__):
                _reject("Explicit schema migration is required before reconciliation")
            receipt = db.scalar(select(RefundReconciliationReceipt)
                                .where(RefundReconciliationReceipt.order_id == order_id)
                                .with_for_update().execution_options(populate_existing=True))
            if receipt is not None:
                if receipt.plan_hash != plan_hash or receipt.plan_json != plan_json:
                    _reject("Conflicting reconciliation plan for this order")
                if not receipt_matches(receipt, order, rows):
                    _reject("Reconciled legacy ledger has drifted")
                if _ledger(order, rows) != _amount(order.refunded_amount):
                    _reject("Current refund accounting is inconsistent")
                return receipt
            before = reconciliation_snapshot(order, rows)
            if before != expected_state:
                _reject("Expected pre-state does not match locked current ledger")
            legacy = [row for row in rows if _legacy(row)]
            if not legacy or {row.id for row in legacy} != seen:
                _reject("Plan must cover every legacy row exactly once, and no V2 rows")
            by_id = {item["id"]: item for item in outcomes}
            for row in legacy:
                item = by_id[row.id]
                if row.status not in (1, 2, 3):
                    _reject("Unknown legacy pre-state")
                if item["refund_number"] != row.refund_number:
                    _reject("Legacy identity mismatch")
                if _amount(item["amount"], positive=True) != _amount(row.amount, positive=True):
                    _reject("Verified legacy amount must match the existing refund amount")
            # Validate the existing ledger's ownership and monetary values before mutation.
            # Only explicitly verified outcomes change; refund identities/amounts remain intact.
            for row in rows:
                if row.shop_id != shop_id:
                    _reject("Refund ownership mismatch")
            for row in legacy:
                row.status = by_id[row.id]["status"]
            succeeded = _ledger(order, rows)
            order.refunded_amount = succeeded
            order.payment_status = 2 if succeeded == 0 else (4 if succeeded == order.paid_amount else 3)
            order.status = derive_status(order.payment_status, order.fulfillment_status)
            after = reconciliation_snapshot(order, rows)
            receipt = RefundReconciliationReceipt(
                order_id=order_id, shop_id=shop_id, plan_hash=plan_hash, operator=operator,
                evidence_reference=evidence_reference, plan_json=plan_json,
                before_json=canonical(before), after_json=canonical(after),
                legacy_fingerprint=legacy_fingerprint(rows))
            db.add(receipt)
        db.flush()
        return receipt
    except Exception:
        db.rollback()
        raise
