"""Isolated accounting, authorization, signature and numbering regressions."""
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import select
from test_order import _callback, _create, _h, _token, client

from app.core.config import settings
from app.core.security import create_access_token, persist_access_token
from app.db.session import SessionLocal
from app.models import Order
from app.services.numbering import next_number


def create_refund(order, token, amount):
    return client.post('/apimanager/api/order/refund/create', params={'shop_id': 1},
                       json={'order_id': order['id'], 'amount': amount}, headers=_h(token))


def detail(order, token):
    return client.post('/apimanager/api/order/service/detail', params={'shop_id': 1},
                       json={'id': order['id']}, headers=_h(token)).json()['data']


def finish(refund, status=2, **extra):
    payload = {'shop_id': 1, 'refund_number': refund['refund_number'],
               'amount': refund['amount'], 'status': status, **extra}
    return _callback(payload, '/payment/refund/callback')


def test_reservation_release_success_and_terminal_conflicts():
    token = _token()
    order = _create(token, '10.00', 1)
    assert _callback({'order_number': order['order_number'], 'amount': '8.00'}).status_code == 200
    refund = create_refund(order, token, '6.00').json()['data']
    assert refund['status'] == 1
    assert detail(order, token)['refunded_amount'] == '0.00'
    assert create_refund(order, token, '2.01').status_code == 400
    assert finish(refund, 3).status_code == 200
    assert finish(refund, 3).status_code == 200
    assert finish(refund, 2).status_code == 409
    refund = create_refund(order, token, '8.00').json()['data']
    assert finish(refund, amount='7.00').status_code == 409
    assert finish(refund, shop_id=999).status_code == 404
    assert finish(refund).status_code == 200
    assert finish(refund).status_code == 200
    assert finish(refund, gateway_refund_id='changed').status_code == 409
    assert detail(order, token)['refunded_amount'] == '8.00'
    assert detail(order, token)['payment_status'] == 4
    assert create_refund(order, token, '0.01').status_code == 400


@pytest.mark.parametrize('amount', ['NaN', 'Infinity', '-1', '0', '0.001', '10000000000', {}, True, None])
def test_bad_amount(amount):
    token = _token()
    order = _create(token, '10', 1)
    _callback({'order_number': order['order_number']})
    assert create_refund(order, token, amount).status_code == 400


def test_auth_and_signatures(monkeypatch):
    token = _token()
    order = _create(token, '10', 1)
    _callback({'order_number': order['order_number']})
    refund = create_refund(order, token, '1').json()['data']
    path = '/apimanager/api/order/refund/update-status'
    payload = {'refund_number': refund['refund_number'], 'status': 2, 'amount': '1'}
    assert client.post(path, params={'shop_id': 1}, json=payload).status_code == 401
    with SessionLocal() as db:
        restricted = create_access_token(1, [999])
        persist_access_token(db, 1, restricted)
    assert client.post(path, params={'shop_id': 1}, json=payload, headers=_h(restricted)).status_code == 403
    assert client.post(path, params={'shop_id': 999}, json=payload, headers=_h(restricted)).status_code == 404
    assert client.post('/apimanager/api/payment/refund/callback', json=payload).status_code == 401
    assert client.post(path, params={'shop_id': 1}, json=payload, headers=_h(token)).status_code == 200
    assert client.post(path, params={'shop_id': 1}, json=payload, headers=_h(token)).status_code == 200
    monkeypatch.setattr(settings, 'payment_webhook_secret', 'CHANGE_ME_WEBHOOK_SECRET')
    assert client.post('/apimanager/api/payment/callback', json={}).status_code == 503


def test_database_sequences_concurrent_sessions_and_rollback():
    def allocate(_):
        with SessionLocal() as db:
            result = next_number(db, 'ORDER')
            db.commit()
            return result
    with ThreadPoolExecutor(max_workers=8) as pool:
        numbers = list(pool.map(allocate, range(40)))
    assert len(set(numbers)) == 40
    with SessionLocal() as db:
        rolled_back = next_number(db, 'ORDER')
        db.rollback()
    assert allocate(None) == rolled_back


def test_mysql_concurrent_reservation_and_completion():
    from app.db.session import engine

    if engine.dialect.name != 'mysql':
        pytest.skip('Requires MySQL row locks; SQLite does not implement FOR UPDATE')
    token = _token()
    order = _create(token, '10', 1)
    _callback({'order_number': order['order_number']})
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: create_refund(order, token, '7'), range(2)))
    assert sorted(r.status_code for r in responses) == [200, 400]
    refund = next(r.json()['data'] for r in responses if r.status_code == 200)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: finish(refund), range(2)))
    assert [r.status_code for r in results] == [200, 200]
    assert detail(order, token)['refunded_amount'] == '7.00'


def test_payment_conflict_and_no_direct_refund_status():
    token = _token()
    order = _create(token, '10', 1)
    _callback({'order_number': order['order_number']})
    assert _callback({'order_number': order['order_number'], 'amount': '9'}).status_code == 409
    assert _callback({'order_number': order['order_number'], 'paid': False}).status_code == 409
    r = client.post('/apimanager/api/order/service/update-payment-status', params={'shop_id': 1},
                    json={'order_id': order['id'], 'payment_status': 4}, headers=_h(token))
    assert r.status_code == 400
    with SessionLocal() as db:
        row = db.scalar(select(Order).where(Order.id == order['id']))
        assert row.refunded_amount == 0
