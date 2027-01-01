from datetime import timedelta

import pytest
from django.contrib.auth.hashers import make_password
from django.db import transaction
from django.utils.timezone import now

from . import gateway, ledger
from . import money_worker as worker
from .common import Fault
from .models import BookingLimit, Case, Order, Posting, Transfer
from .test_acceptance import act, book, loaded, make_env


@pytest.fixture
def env():
    return make_env()


pytestmark = pytest.mark.django_db(transaction=True)


def drain():
    for _ in range(12):
        if not worker.work():
            break
    assert not Transfer.objects.exclude(lease="").exists()


def pay(t, u, order, decline=False):
    return act(
        u,
        t,
        "orders/" + order["id"] + "/payments",
        amount=order["total"],
        decline=decline,
    )


def buy(t, u, **kw):
    h = book(t, u, **kw)
    assert h["status"] == "hold" and not h["code"]
    pay(t, u, h)
    drain()
    o = Order.objects.get(pk=h["id"])
    assert o.status == "confirmed" and o.code
    return o


def done(t, o, absent=False):
    t.refresh_from_db()
    t.state["phase"] = "done"
    t.save()
    for s in o.seat_set.filter(active=True):
        s.state.update(absent=absent, board=not absent)
        s.active = not absent
        s.save()
    with transaction.atomic():
        ledger.settle(t)
        ledger.settle(t)


def test_purchase_and_refund(env):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u, more=[dict(seat=8)])
    s = o.seat_set.first()
    assert ledger.balance(t.carrier_id)["pending"] == 120000
    assert s.state["paid"]
    for user in [other, u]:
        if user == other:
            with pytest.raises(Order.DoesNotExist):
                act(
                    user,
                    t,
                    "orders/" + o.id + "/refunds",
                    seats=[s.pk],
                    manual=False,
                    amount=57000,
                )
        else:
            act(
                u,
                t,
                "orders/" + o.id + "/refunds",
                seats=[s.pk],
                manual=False,
                amount=57000,
            )
    with pytest.raises(Fault):
        act(
            u,
            t,
            "orders/" + o.id + "/refunds",
            seats=[s.pk],
            manual=False,
            amount=57000,
        )
    drain()
    assert o.seat_set.filter(active=True).count() == 1
    done(t, o)
    assert ledger.balance(t.carrier_id)["available"] == 63000
    assert Posting.objects.filter(credit="provider").count() == 1


def test_no_show_and_double_withdrawal(env):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    done(t, o, True)
    assert ledger.balance(t.carrier_id)["reserve"] == 60000
    t.spec["stops"][0]["at"] = (now() - timedelta(days=4)).isoformat()
    t.save()
    ledger.maturity()
    assert ledger.balance(t.carrier_id)["available"] == 60000
    owner.pin_hash = make_password("3729")
    owner.save()
    d = dict(
        carrier=t.carrier_id, pin="3729", amount=50000, token="test-card", last4="4477"
    )
    with pytest.raises(Fault):
        act(driver, t, "finance/payouts", **d)
    x = act(owner, t, "finance/payouts", key="once", **d)
    assert x == act(owner, t, "finance/payouts", key="once", **d)
    with pytest.raises(Fault):
        act(owner, t, "finance/payouts", **d)
    op = worker.claim()
    result = gateway.send(op)
    Transfer.objects.filter(pk=op.id).update(due=now())
    drain()
    worker.apply(op, result)
    b = ledger.balance(t.carrier_id)
    assert (b["available"], b["paidOut"], b["outgoing"]) == (10000, 50000, 0)


def test_decline_and_reuse(env):
    t, *_, u = env
    h = book(t, u)
    pay(t, u, h, True)
    drain()
    assert not Posting.objects.exists()
    pay(t, u, h)
    drain()
    assert Order.objects.get(pk=h["id"]).status == "confirmed"


def test_throttle(env):
    t, *_, u = env
    for _ in range(2):
        h = book(t, u, submit=False)
        with pytest.raises(Fault):
            book(t, u, n=8, submit=False)
        act(u, t, "orders/" + h["id"] + "/cancel", seatId=h["first"], reason="Отмена")
    with pytest.raises(Fault):
        book(t, u, n=8)
    BookingLimit.objects.update(until=now())
    buy(t, u)


@pytest.mark.parametrize("occupied", [True, False])
def test_late_payment(env, occupied):
    t, driver, _, owner, other, u = env
    h = book(t, u)
    pay(t, u, h)
    Order.objects.filter(pk=h["id"]).update(expires=now() - timedelta(seconds=1))
    if occupied:
        book(t, other, submit=False)
    drain()
    assert Order.objects.get(pk=h["id"]).status == (
        "expired" if occupied else "confirmed"
    )
    assert ledger.balance(t.carrier_id)["pending"] == (0 if occupied else 60000)


def test_manifest_timeout(env):
    t, driver, *_, u = env
    t.state["checked"] = True
    t.save()
    with transaction.atomic():
        loaded(t, driver)
    h = book(t, u)
    pay(t, u, h)
    drain()
    o = Order.objects.get(pk=h["id"])
    assert o.status == "waiting"
    o.expires = now() - timedelta(seconds=1)
    o.save()
    with transaction.atomic():
        loaded(t, driver)
    drain()
    assert not Posting.objects.exists()
    assert Transfer.objects.get().status == "failed"


def test_waitlist_accept_only_once(env):
    from .models import Proposal
    from .test_features import join

    t, driver, _, owner, other, u = env
    t.spec["bus"]["quota"] = [7]
    t.save()
    h = book(t, u, submit=False)
    assert 590 < (Order.objects.get(pk=h["id"]).expires - now()).total_seconds() <= 600
    rid = join(t, other)
    act(u, t, "orders/" + h["id"] + "/cancel", seatId=h["first"], reason="Отмена")
    p = Proposal.objects.get()
    assert 290 < (p.until - now()).total_seconds() <= 300
    a = act(other, t, "waitlist", action="accept", id=rid)
    p.refresh_from_db()
    assert 590 < (p.until - now()).total_seconds() <= 600
    assert a == act(other, t, "waitlist", action="accept", id=rid)
    t.refresh_from_db()
    result = act(
        other,
        t,
        "orders",
        order=p.order_id,
        total=60000,
        rev=t.rev,
        people=[
            dict(
                name="Тест Два",
                type="пример",
                birth="2000-01-01",
                country="Россия",
                gender="М",
                number="TEST",
                seat=7,
                self=True,
            )
        ],
    )
    pay(t, other, result)
    drain()
    assert Order.objects.get(pk=p.order_id).status == "confirmed"


def test_cutover(env, settings):
    from .management.commands.prepay_cutover import transition
    from .models import Request
    from .test_features import join

    t, driver, dispatch, owner, other, u = env
    settings.PREPAY = False
    t.spec["bus"]["quota"] = [7]
    t.save()
    legacy = book(t, u)
    phone = act(
        dispatch,
        t,
        "phone-orders",
        a=0,
        b=1,
        items=[dict(seat=8)],
        name="Тест",
        phone="70000000009",
    )
    join(t, other)
    settings.PREPAY = True
    assert transition(False)["orders"] == 1
    assert transition(True)["requests"] == 1
    assert Order.objects.get(pk=legacy["id"]).status == "cancelled"
    assert Order.objects.get(pk=phone["id"]).status == "confirmed"
    assert Request.objects.get().state == "ended"
    assert not BookingLimit.objects.exists()
    new = buy(t, u)
    assert transition(True) == {"already": True}
    assert new.seat_set.get().active


def test_cancellation_and_timeout(env):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u, more=[dict(seat=8, bags=1)])
    h = book(t, other, n=10)
    pay(t, other, h)
    t.refresh_from_db()
    act(dispatch, t, "withdraw", cancelBookings=True, rev=t.rev)
    drain()
    assert Transfer.objects.get(kind="refund").amount == 130000
    assert not t.seat_set.filter(active=True).exists()
    assert not any(ledger.balance(t.carrier_id).values())
    assert not BookingLimit.objects.exists()
    assert o.notice_set.filter(kind="withdraw").exists()


def test_refund_boundaries(env):
    from .checkout import quote

    t, *_, u = env
    s = buy(t, u, bags=1).seat_set.get()
    start = ledger.departure(t, s)
    for seconds, amount in [
        (7201, 66500),
        (7200, 66500),
        (7199, 59500),
        (1, 59500),
        (0, 52500),
        (-10800, 52500),
    ]:
        assert quote(t, s, start - timedelta(seconds=seconds)) == (amount, seconds <= 0)
    t.state["delay"] = 61
    assert quote(t, s, start) == (70000, False)


def test_after_departure_debt_and_repayment(env):
    from .checkout import finance

    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    done(t, o)
    owner.pin_hash = make_password("3729")
    owner.save()
    d = dict(
        carrier=t.carrier_id, pin="3729", amount=60000, token="test-card", last4="4477"
    )
    with pytest.raises(Fault):
        act(owner, t, "finance/payouts", **{**d, "pin": "1111"})
    with pytest.raises(Fault):
        finance(driver, {"carrier": t.carrier_id})
    act(owner, t, "finance/payouts", **d)
    drain()
    t.spec["stops"][0]["at"] = (now() - timedelta(hours=1)).isoformat()
    t.save()
    r = act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[o.seat_set.get().pk],
        amount=45000,
        manual=True,
        reason="Опоздание",
    )
    act(dispatch, t, "finance/review", action="approve", id=r["id"], reason="Проверено")
    drain()
    assert ledger.balance(t.carrier_id)["debt"] == ledger.reserve_used() == 45000
    with transaction.atomic():
        op = Transfer.objects.get(pk=r["id"])
        ledger.post(op, "Следующий рейс", "provider", "available", 20000)
        assert ledger.balance(t.carrier_id)["debt"] == 25000
        ledger.post(op, "Начисление", "pending", "available", 30000)
        assert ledger.balance(t.carrier_id)["available"] == 5000
        assert ledger.reserve_used() == 0


def test_frozen_until_review(env, monkeypatch):
    from . import checkout

    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    done(t, o, True)
    at = ledger.departure(t, o.seat_set.get())
    monkeypatch.setattr(checkout, "now", lambda: at + timedelta(hours=72))
    r = act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[o.seat_set.get().pk],
        amount=45000,
        manual=True,
        reason="Болезнь",
    )
    monkeypatch.setattr(ledger, "now", lambda: at + timedelta(hours=75))
    monkeypatch.setattr(worker, "now", lambda: at + timedelta(hours=75))
    ledger.maturity()
    assert ledger.balance(t.carrier_id)["reserve"] == 60000
    with pytest.raises(Fault):
        act(
            dispatch,
            t,
            "finance/review",
            action="approve",
            id=r["id"],
            reason="Проверено",
        )
    act(
        dispatch,
        t,
        "finance/review",
        action="approve",
        basis="illness",
        id=r["id"],
        reason="Проверено",
    )
    drain()
    assert ledger.balance(t.carrier_id)["available"] == 15000


def test_unknown_payment(env):
    t, *_, u = env
    h = book(t, u)
    pay(t, u, h)
    attempt = worker.claim()
    Transfer.objects.update(sent=now() - timedelta(days=1), due=now())
    assert not worker.claim()
    worker.apply(attempt, gateway.send(attempt))
    assert Transfer.objects.get().status == "unknown"
    assert Case.objects.filter(kind="Сверка платежа").exists()
    assert not Posting.objects.exists()


def test_gateway_contract(env, settings, monkeypatch):
    import io
    import json

    t, *_, u = env
    settings.CHECKOUT = "yookassa"
    settings.YOO_SHOP_ID = "111"
    settings.YOO_SHOP_KEY = "live_forbidden"
    h = book(t, u)
    with pytest.raises(Fault):
        pay(t, u, h)
    settings.YOO_SHOP_KEY = "test_sandbox"
    pay(t, u, h)
    seen = []

    def mock(request, timeout):
        seen.append(request)
        d = json.loads(request.data)
        return io.BytesIO(
            json.dumps(
                dict(
                    id="original",
                    status="waiting_for_capture" if len(seen) == 1 else "succeeded",
                    test=True,
                    amount=d["amount"],
                    recipient={"account_id": "111"},
                    metadata=json.loads(seen[0].data)["metadata"],
                )
            ).encode()
        )

    class Remote:
        open = staticmethod(mock)

    monkeypatch.setattr(gateway, "build_opener", lambda *args: Remote())
    drain()
    assert len(seen) == 2 and seen[1].full_url.endswith("/original/capture")
    assert json.loads(seen[0].data)["capture"] is False
    assert Order.objects.get().status == "confirmed"


def test_legacy_offline_payment_denied(env):
    from .models import Charge
    from .test_acceptance import visit

    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    s = o.seat_set.get()
    visit(t, dispatch, "arrive")
    visit(t, dispatch, "board", seatId=s.id)
    for kind in ("paid", "undo"):
        with pytest.raises(Fault):
            visit(t, dispatch, kind, seatId=s.id, field="paid", reason="Тест")
    assert not Charge.objects.filter(seat=s).exists()


def test_double_payment_parallel_issues_once(env):
    from .test_acceptance import race

    t, *_, u = env
    h = book(t, u)
    result = race(2, lambda _: pay(t, u, h))
    assert result[0][0]["id"] == result[1][0]["id"]
    drain()
    assert Posting.objects.count() == Transfer.objects.count() == 1


def test_ten_seats_and_concurrent_payout(env):
    from .checkout import finance
    from .models import Carrier, Member
    from .test_acceptance import race

    t, driver, dispatch, owner, other, u = env
    t.spec["fares"]["0-1"] = 100000
    t.save()
    o = buy(t, u, n=1, more=[dict(seat=i) for i in range(2, 11)])
    absent = o.seat_set.first()
    absent.active = False
    absent.state["absent"] = True
    absent.save()
    done(t, o)
    money = ledger.balance(t.carrier_id)
    assert (money["available"], money["reserve"]) == (900000, 100000)
    other_carrier = Carrier.objects.create(
        state="active", name="Второй", config={"independent": other.id}
    )
    Member.objects.create(carrier=other_carrier, user=other, role="driver")
    assert not finance(other, {"carrier": other_carrier.pk})["items"]
    with pytest.raises(Fault):
        finance(other, {"carrier": t.carrier_id})
    owner.pin_hash = make_password("3729")
    owner.save()
    d = dict(
        carrier=t.carrier_id, pin="3729", amount=700000, token="test-card", last4="4477"
    )
    results = race(2, lambda _: act(owner, t, "finance/payouts", **d))
    assert sum(isinstance(x, dict) for x, _ in results) == 1
    assert ledger.balance(t.carrier_id)["outgoing"] == 700000
    Member.objects.filter(user=owner).update(active=False)
    drain()
    assert ledger.balance(t.carrier_id)["available"] == 900000


def test_payment_after_explicit_cancel(env):
    t, *_, u = env
    h = book(t, u)
    pay(t, u, h)
    op = worker.claim()
    act(u, t, "orders/" + h["id"] + "/cancel", seatId=h["first"], reason="Отмена")
    worker.apply(op, dict(id="external", status="succeeded"))
    worker.apply(op, dict(id="external", status="succeeded"))
    drain()
    assert Transfer.objects.filter(kind="refund", status="done").count() == 1
    assert (
        Posting.objects.count() == 2
        and ledger.totals(Posting.objects.all())["refund"] == 0
    )
    assert not Order.objects.get().code


def test_refund_recovery(env):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    op = act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[o.seat_set.get().pk],
        amount=57000,
        manual=False,
    )
    attempt = worker.claim()
    worker.apply(attempt, dict(status="canceled", id="failed-id"))
    assert Case.objects.filter(kind="Сверка платежа").exists()
    with pytest.raises(Fault):
        act(driver, t, "finance/recheck", **op)
    other.admin = True
    other.save()
    act(other, t, "finance/recheck", **op)
    with pytest.raises(Fault):
        act(other, t, "finance/recheck", **op)
    drain()
    assert Posting.objects.filter(credit="provider").count() == 1
    assert ledger.balance(t.carrier_id)["pending"] == 3000


@pytest.mark.parametrize(
    "seconds,allowed", [(10800, True), (10801, False), (259201, False)]
)
def test_review_deadline(env, monkeypatch, seconds, allowed):
    from . import checkout

    t, driver, dispatch, owner, other, u = env
    o = buy(t, u)
    at = ledger.departure(t, o.seat_set.get())
    monkeypatch.setattr(checkout, "now", lambda: at + timedelta(seconds=seconds))
    claim = act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[o.seat_set.get().pk],
        amount=45000,
        manual=True,
        reason="Опоздание",
    )
    review = lambda: act(
        dispatch,
        t,
        "finance/review",
        action="approve",
        id=claim["id"],
        reason="Решение",
    )
    if allowed:
        review()
    else:
        with pytest.raises(Fault):
            review()


@pytest.mark.parametrize("in_flight", [True, False])
def test_trip_cancel_after_partial_refund(env, in_flight):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u, more=[dict(seat=8)])
    act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[o.seat_set.first().id],
        manual=False,
        amount=57000,
    )
    if not in_flight:
        drain()
    t.refresh_from_db()
    act(dispatch, t, "withdraw", cancelBookings=True, rev=t.rev)
    drain()
    assert (
        sum(
            Transfer.objects.filter(kind="refund", status="done").values_list(
                "amount", flat=True
            )
        )
        == 120000
    )
    assert {s.state["refunded"] for s in o.seat_set.all()} == {60000}
    assert not any(ledger.balance(t.carrier_id).values())


def test_exception_requires_review_before_departure(env):
    t, driver, dispatch, owner, other, u = env
    o = buy(t, u, bags=1)
    seat = o.seat_set.get()
    request = act(
        u,
        t,
        "orders/" + o.id + "/refunds",
        seats=[seat.id],
        amount=70000,
        manual=True,
        exception=True,
        reason="Место не предоставлено",
    )
    assert o.seat_set.get().active
    with pytest.raises(Fault):
        act(
            dispatch,
            t,
            "finance/review",
            action="approve",
            id=request["id"],
            reason="Проверено",
        )
    act(
        dispatch,
        t,
        "finance/review",
        action="full",
        id=request["id"],
        reason="Место не предоставлено",
    )
    drain()
    assert o.seat_set.get().state["refunded"] == 70000
    assert not any(ledger.balance(t.carrier_id).values())
