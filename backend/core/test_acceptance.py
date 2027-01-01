"""Приёмка на настоящей PostgreSQL. Каждая команда идёт через транзакцию приложения."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from time import perf_counter
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client
from django.utils.timezone import localdate, now

from .booking import capacity
from .commands import command
from .common import Fault, logged
from .driver import manifest, mark
from .jobs import work
from .models import (
    Account,
    Carrier,
    Case,
    Directory,
    Event,
    Job,
    Member,
    Order,
    Pattern,
    Plan,
    Review,
    Seat,
    Trip,
    Vehicle,
)
from .public import query, ratings, search
from .schedule import generate, publish

pytestmark = pytest.mark.django_db(transaction=True)


def act(user, t, op, key=None, **data):
    d = dict(trip=t.id, **data)

    def fn(e):
        if op == "sync":
            tr = Trip.objects.select_for_update().get(pk=t.id)
            e.trip = tr
            e.carrier = tr.carrier
            return mark(tr, user, d, e)
        return command(op, user, d, e)

    return logged(user, key or str(uuid4()), op, d, fn)


@pytest.fixture
def env(settings):
    # Existing postpaid bookings remain valid for the migration and staff workflows.
    settings.PREPAY = False
    return make_env()


def make_env():
    c = Carrier.objects.create(name="Тест", state="active")
    Plan.objects.create()
    users = [
        Account.objects.create(
            phone=f"700000000{i:02}",
            email=f"fixture{i}@example.test",
            verified_at=now(),
        )
        for i in range(5)
    ]
    for i, role in enumerate(["driver", "dispatch", "owner", "driver"]):
        Member.objects.create(carrier=c, user=users[i], role=role)
    v = Vehicle.objects.create(
        carrier=c,
        spec=dict(
            rows=[[1, 2, -1, 3], [4, 5, -1, 6], [7, 8, -1, 9], [10, 11, 12, 13]],
            units=3,
            mass=30000,
            bagPrice=10000,
            quota=list(range(1, 14)),
        ),
    )
    stops = []
    for i, city in enumerate(["Махачкала", "Кизляр", "Кизляр", "Астрахань"]):
        x = Directory.objects.create(
            detail=dict(
                city=city,
                zone="Europe/Astrakhan" if i == 3 else "Europe/Moscow",
                address="Демо",
            )
        )
        stops.append(dict(id=x.id, time=["10:00", "16:10", "16:20", "22:00"][i]))
    t = publish(
        c,
        dict(
            vehicle=v.pk,
            driver=users[0].pk,
            stops=stops,
            fares={"0-1": 60000, "0-3": 120000, "1-3": 70000, "2-3": 70000},
        ),
        localdate() + timedelta(days=1),
    )
    return t, *users


def book(t, u, a=0, b=1, n=7, bags=0, more=None, submit=True):
    items = [dict(seat=n, bags=bags)] + (more or [])
    h = act(u, t, "holds", a=a, b=b, items=items)
    if not submit:
        return h
    people = [
        dict(
            name="Тест Тестов",
            type="паспорт",
            birth="2000-01-01",
            country="Россия",
            gender="М",
            number="DOC-SENSITIVE",
            seat=p["seat"],
            self=i == 0,
            consent=True,
        )
        for i, p in enumerate(items)
    ]
    return act(u, t, "orders", order=h["id"], people=people)


def visit(t, u, k, **kwargs):
    t.refresh_from_db()
    return act(u, t, "sync", kind=k, index=t.state["index"], rev=t.rev, **kwargs)


def loaded(t, u):
    t.refresh_from_db()
    return manifest(t, u, "device")


def race(n, fn):
    barrier = Barrier(n)

    def run(i):
        try:
            connections["default"].ensure_connection()
            barrier.wait(timeout=30)
            start = perf_counter()
            try:
                ok = fn(i)
            except Fault as e:
                ok = e.body["code"]
            return ok, perf_counter() - start
        finally:
            connections.close_all()

    with ThreadPoolExecutor(n) as pool:
        return list(pool.map(run, range(n)))


def test_01_fifty(env):
    t, driver, dispatch, *_ = env
    users = Account.objects.bulk_create(
        [Account(phone=str(71000000000 + i)) for i in range(50)]
    )

    def attempt(i):
        if i == 0:
            act(
                dispatch,
                t,
                "phone-orders",
                a=0,
                b=1,
                items=[dict(seat=7, bags=1)],
                phone=driver.phone,
                name="Звонок",
            )
        else:
            book(
                t,
                users[i],
                b=3,
                n=7,
                bags=1,
                more=[dict(seat=8, bags=1)] if i % 2 else [],
                submit=False,
            )
        return "success"

    results = race(50, attempt)
    assert [r for r, _ in results].count("success") == 1
    assert all(r in ("SEAT_TAKEN", "success") for r, _ in results)
    assert Order.objects.count() == 1 and Seat.objects.filter(seat=7).count() == 1
    assert capacity(t, 0, 1)[0] == 3 - Seat.objects.count()
    print("hold p95", sorted(s for _, s in results)[47])
    times = race(
        50,
        lambda i: len(
            search(
                dict(date=str(t.day), **{"from": "Кизляр", "to": "Астрахань"}), None
            )["items"]
        ),
    )
    assert all(v for v, _ in times)
    print("search p95", sorted(s for _, s in times)[47])


@pytest.mark.parametrize("reverse", [False, True])
def test_02_adjacent(env, reverse):
    t, *_, u = env
    for a, b in [(0, 1), (1, 3)] if reverse else [(1, 3), (0, 1)]:
        assert book(t, u, a, b)["code"]
    with pytest.raises(Fault, match="Кресло"):
        book(t, u, b=3)
    assert Order.objects.count() == 2


def test_03_cancel_and_bags(env):
    t, d, m, o, r, u = env
    h = book(t, u, bags=1, more=[dict(seat=8, bags=1)])

    def attempt(i):
        if i == 0:
            act(u, t, "cancel", seatId=h["first"], reason="Отмена")
        else:
            book(t, [d, m, o][i - 1], n=i, bags=1, submit=False)
        return "ok"

    result = race(4, attempt)
    assert sum(r == "ok" for r, _ in result) in (2, 3)
    assert min(capacity(t, 0, 1)) >= 0
    assert Seat.objects.get(seat=8).active
    assert not Seat.objects.get(seat=7).active


def next_city(t, m):
    visit(t, m, "arrive")
    visit(t, m, "close")
    visit(t, m, "depart")


def test_04_arrival(env):
    t, d, m, *_, u = env
    h = book(t, u, 2, 3)
    act(m, t, "delay", minutes=40, rev=1 + 2)
    next_city(t, m)
    visit(t, m, "arrive")
    with pytest.raises(Fault, match="городе"):
        book(t, u, 2, 3, n=6)
    visit(t, m, "close")
    assert Seat.objects.get(pk=h["first"]).active
    with pytest.raises(Fault):
        visit(t, m, "absent", seatId=h["first"])


@pytest.mark.parametrize("late", [False, True])
def test_05_receipt(env, late):
    t, d, m, *_, u = env
    old = book(t, u, 1, 3, n=6)
    next_city(t, m)
    loaded(t, d)
    h = book(t, u, 1, 3)
    snap = loaded(t, d)
    assert h["status"] == "waiting" and not h["code"]
    args = dict(rev=snap["rev"], assignment=1, device="device", order=h["id"])
    if late:
        visit(t, m, "arrive")
        with pytest.raises(Fault):
            act(d, t, "manifest-receipts", **args)
    else:
        act(d, t, "manifest-receipts", **args)
    assert Seat.objects.get(pk=h["first"]).active != late
    assert Seat.objects.get(pk=old["first"]).active


def test_06_replay(env):
    t, d, m, o, r, u = env
    h = book(t, u)
    loaded(t, d)
    data = dict(
        kind="paid", seatId=h["first"], index=0, device="device", assignment=1, seq=1
    )
    first = act(d, t, "sync", "key", **data)
    assert first == act(d, t, "sync", "key", **data)
    with pytest.raises(Fault):
        act(d, t, "sync", "key", **{**data, "seq": 2})
    assert Event.objects.filter(kind="paid").count() == 1


def test_07_replacement(env):
    t, d, m, *_, u = env
    h = book(t, u, bags=2)
    v = Vehicle.objects.create(
        carrier=t.carrier,
        spec={
            **t.spec["bus"],
            "rows": [[1, 2, -1, 3], [4, 5, -1, 6], [7, 8, 9, 10]],
            "units": 1,
            "name": "Малый",
        },
    )
    act(m, t, "replacement", vehicle=v.pk, rev=3)
    t.refresh_from_db()
    r = t.state["replacement"]
    assert r["short"] and r["offers"][0]["decision"] == "pending"
    with pytest.raises(Fault):
        act(m, t, "replacement", apply=True, rev=t.rev)
    assert Seat.objects.get(pk=h["first"]).active and t.vehicle != v


def test_08_extend(env):
    t, d, m, *_, u = env
    a = book(t, u, bags=1)
    b = book(t, u, 1, 3, bags=3)
    visit(t, m, "arrive")
    visit(t, m, "board", seatId=a["first"])
    visit(t, m, "close")
    visit(t, m, "depart")
    visit(t, m, "arrive")
    visit(t, m, "close")
    with pytest.raises(Fault, match="выход"):
        visit(t, m, "depart")
    for n, code in [(7, "SEAT_TAKEN"), (8, "BAG_LIMIT")]:
        with pytest.raises(Fault) as e:
            act(
                m,
                t,
                "extend",
                seatId=a["first"],
                b=3,
                price=70000,
                seat=n,
                consent=True,
            )
        assert e.value.body["code"] == code
    visit(t, m, "dispute", seatId=a["first"], reason="Обращение")
    act(
        m,
        t,
        "company/resolve",
        carrier=t.carrier_id,
        id=Case.objects.get().id,
        reason="Проверено",
    )
    assert Seat.objects.get(pk=b["first"]).active


def test_09_assignment(env):
    t, d, m, o, r, u = env
    book(t, u)
    loaded(t, d)
    c = t.carrier
    c.until = now() - timedelta(days=1)
    c.save()
    act(m, t, "assign", driver=r.pk, reason="Передача", rev=3)
    act(o, t, "company/revoke", carrier=c.id, id=d.member_set.get().pk)
    with pytest.raises(Fault):
        loaded(t, d)
    snap = loaded(t, r)
    assert len(snap["people"]) == 1
    with pytest.raises(Fault):
        book(t, u, n=1)
    client = Client()
    session = client.session
    session.update(dict(uid=d.pk, epoch=1))
    session.save()
    response = client.post(
        "/api/v1/sync",
        dict(
            trip=t.id,
            index=0,
            kind="paid",
            seatId=1,
            assignment=1,
            device="device",
            seq=9,
        ),
        content_type="application/json",
        HTTP_IDEMPOTENCY_KEY="old",
    )
    assert (
        response.status_code == 403
        and Case.objects.filter(kind="Спорная отметка").exists()
    )


def test_10_review(env):
    t, d, m, *_, u = env
    h = book(t, u)
    act(u, t, "complaint", seatId=h["first"], text="Не посадили")
    visit(t, m, "arrive")
    visit(t, m, "board", seatId=h["first"])
    visit(t, m, "close")
    visit(t, m, "depart")
    visit(t, m, "arrive")
    visit(t, m, "exit", seatId=h["first"])
    data = dict(seatId=h["first"], text="Тест", ratings=[5, 4, 0, 5, 4, 0], score=5)
    act(u, t, "reviews", **data)
    with pytest.raises(Fault):
        act(u, t, "reviews", **data)
    Review.objects.update(visible=True)
    assert not ratings(t.carrier)["reviews"] and not ratings(t.carrier)["boarded"]


def test_11_delivery(env):
    t, d, m, o, r, u = env
    h = book(t, u)
    act(o, t, "company/settings", carrier=t.carrier_id, sms="lost", ticket="reject")
    while work():
        pass
    sms = Job.objects.get(kind="sms", payload__action="confirmed")
    assert sms.receipt and sms.state == "waiting"
    receipt = sms.receipt
    sms.due = now()
    sms.save()
    work()
    sms.refresh_from_db()
    assert sms.state == "done" and sms.receipt == receipt and sms.attempts == 2
    for j in Job.objects.filter(state="failed"):
        assert j.deadline
        act(m, t, "company/fallback", carrier=t.carrier_id, id=j.id, reason="Резерв")
    assert Job.objects.filter(state="backup").exists()
    assert Seat.objects.get(pk=h["first"]).active


def test_12_access(env):
    t, d, m, *_, u = env
    c = Carrier.objects.create(name="Другая")
    Member.objects.create(carrier=c, role="dispatch", user=u)
    with pytest.raises(Fault):
        loaded(t, u)
    with pytest.raises(Fault):
        query("company", {"id": t.carrier_id}, u)
    book(t, u)
    assert "DOC-SENSITIVE" not in str(list(Event.objects.values())) + str(
        list(Job.objects.values())
    ) + Seat.objects.get().identity + str(loaded(t, d))
    client = Client(enforce_csrf_checks=True)

    def post(path, data, csrf=True):
        return client.post(
            "/api/v1/auth/" + path,
            data,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=client.cookies["mr_csrf"].value if csrf else "",
        )

    client.get("/api/v1/me")
    assert post("login", {}, False).status_code == 403
    for op in ("verify", "challenges", "change"):
        assert post(op, {}).status_code == 404


def test_invitation(env):
    t, d, m, o, r, u = env
    inv = act(o, t, "invite", carrier=t.carrier_id, email=u.email, role="driver")
    act(u, t, "accept", pin="1428", **inv)
    with pytest.raises(Fault):
        act(u, t, "accept", pin="1428", **inv)


def test_calendar(env):
    t, d, m, o, r, u = env
    c = t.carrier

    def spec(reverse):
        stops = [
            dict(id=x["id"], time=time, offset=i)
            for i, (x, time) in enumerate(
                zip(
                    [t.spec["stops"][j] for j in ([3, 1] if reverse else [1, 3])],
                    ["23:30", "06:30"],
                )
            )
        ]
        day = localdate() + timedelta(days=3 + int(reverse))
        return {
            "vehicle": t.vehicle_id,
            "driver": d.pk,
            "stops": stops,
            "fares": {"0-1": 50000},
            "from": str(day),
            "to": str(day),
            "days": [day.weekday()],
        }

    for reverse in [True, False]:
        p = Pattern.objects.create(carrier=c, spec=spec(reverse))
        generate(p)
        generate(p)
        assert p.trip_set.count() == 1
    x = spec(False)
    x["driver"] = r.pk
    x["vehicle"] = Vehicle.objects.create(carrier=c, spec=t.spec["bus"]).pk
    with pytest.raises(Fault, match="слот"):
        publish(c, x, x["from"])
    c.slots = 2
    c.save()
    assert publish(c, x, x["from"]).slot == 2


def test_hold_queries_do_not_grow_with_occupancy(env):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    t, *_, u = env
    with CaptureQueriesContext(connection) as empty:
        book(t, u, n=1, submit=False)
    book(t, u, n=2, more=[{"seat": i} for i in range(3, 12)])
    with CaptureQueriesContext(connection) as full:
        book(t, u, n=12, submit=False)
    assert len(full) <= len(empty)
    assert capacity(t, 0, 1) == [3, 30000]


def test_hold_clock_and_replay(env):
    from datetime import datetime

    t, *_, u = env
    client = Client()
    session = client.session
    session.update({"uid": u.pk, "epoch": u.epoch})
    session.save()

    def hold():
        return client.post(
            "/api/v1/holds",
            {"trip": t.pk, "a": 0, "b": 1, "items": [{"seat": 7}]},
            content_type="application/json",
            HTTP_IDEMPOTENCY_KEY="lost-response",
        ).json()

    first = hold()
    replay = hold()
    assert replay["id"] == first["id"] and replay["expires"] == first["expires"]
    assert first["now"] < replay["now"] < first["expires"]
    assert datetime.fromisoformat(first["expires"]) - datetime.fromisoformat(
        first["now"]
    ) <= timedelta(minutes=5)
    assert Event.objects.filter(kind="holds").count() == 1
    assert Seat.objects.count() == 1
    # Even a cached result must not be replayed after session revocation.
    Account.objects.filter(pk=u.pk).update(epoch=u.epoch + 1)
    assert hold()["code"] == "DENIED"
    u.refresh_from_db()
    Order.objects.update(expires=now())
    with pytest.raises(Fault):
        act(u, t, "orders", order=first["id"], people=[])
    assert not Event.objects.filter(kind="orders").exists()
    assert not Job.objects.filter(payload__action="confirmed").exists()
    assert book(t, u)["code"]
    assert Seat.objects.filter(active=True).count() == 1


def test_confirmation_shares_seats_across_notices_and_delivery(env):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    from .models import Notice

    t, *_, u = env
    with CaptureQueriesContext(connection) as queries:
        order = book(t, u, more=[{"seat": 8}])["id"]
    assert (
        Notice.objects.filter(order_id=order, recipient=u, kind="confirmed").count()
        == 2
    )
    jobs = Job.objects.filter(payload__order=order)
    assert jobs.filter(kind="ticket", payload__action="confirmed").count() == 1
    sms = jobs.filter(kind="sms", payload__user=u.id)
    assert sms.filter(payload__action="confirmed").count() == 1
    assert sms.filter(payload__action="before").count() == 2
    assert sms.filter(payload__action="exitSoon").count() == 2
    # Only availability and confirmation should read seats. The notification
    # path reuses the same instances, including the newly assigned passengers.
    reads = [q["sql"] for q in queries if q["sql"].lstrip().startswith("SELECT")]
    assert sum("core_seat" in sql for sql in reads) == 2
    assert not any('JOIN "core_proposal"' in q["sql"] for q in queries)


def test_concurrent_retry_and_hold_limit_without_queue(env):
    t, *_, u = env

    def retry(_):
        return act(u, t, "holds", key="same", a=0, b=1, items=[{"seat": 7}])

    results = race(8, retry)
    assert all(result == results[0][0] for result, _ in results)
    assert Order.objects.count() == Seat.objects.count() == 1
    assert Event.objects.filter(kind="holds").count() == 1
    with pytest.raises(Fault) as error:
        act(u, t, "holds", key="same", a=0, b=1, items=[{"seat": 8}])
    assert error.value.body["code"] == "KEY_REUSED"
    book(t, u, n=8, submit=False)
    book(t, u, n=9, submit=False)
    with pytest.raises(Fault, match="Завершите"):
        book(t, u, n=10, submit=False)
    Order.objects.filter(pk=results[0][0]["id"]).update(expires=now())
    book(t, u, n=7, submit=False)
    assert Order.objects.filter(status="expired").count() == 1
    assert Seat.objects.filter(active=True).count() == 3


def test_booking_reads_match_orm(env):
    from django.db import transaction

    from .booking_reads import lock_account, lock_trip, order_seats

    t, *_, u = env
    purchase = book(t, u, more=[{"seat": 8}])

    def compare(actual, expected):
        for field in expected._meta.concrete_fields:
            assert field.value_from_object(actual) == field.value_from_object(expected)

    with transaction.atomic():
        compare(lock_account(u.pk, u.epoch), Account.objects.get(pk=u.pk))
        trip = lock_trip(t.pk)
        compare(trip, Trip.objects.get(pk=t.pk))
        compare(trip.carrier, t.carrier)
        order, parts = order_seats(trip, purchase["id"])
        compare(order, Order.objects.get(pk=purchase["id"]))
        compare(order.buyer, u)
        for part, expected in zip(parts, order.seat_set.order_by("pk"), strict=True):
            compare(part, expected)
            assert part.order is order


def test_group_confirmation_rolls_back_with_outbox(env, monkeypatch):
    from . import jobs
    from .models import Notice

    t, *_, u = env
    hold = book(t, u, n=9, more=[{"seat": 7}], submit=False)
    assert Seat.objects.get(pk=hold["first"]).seat == 9
    people = [
        {
            "name": "Тест Тестов",
            "type": "паспорт",
            "birth": "2000-01-01",
            "country": "Россия",
            "gender": "М",
            "number": "TEST",
            "seat": n,
            "self": n == 9,
            "consent": True,
        }
        for n in (7, 9)
    ]
    enqueue = jobs.enqueue

    def interrupted(*args, **kwargs):
        enqueue(*args, **kwargs)
        raise RuntimeError("outbox interrupted")

    def submit():
        return act(u, t, "orders", key="group", order=hold["id"], people=people)

    with monkeypatch.context() as patch:
        patch.setattr(jobs, "enqueue", interrupted)
        with pytest.raises(RuntimeError, match="outbox interrupted"):
            submit()
    assert Order.objects.get(pk=hold["id"]).status == "hold"
    assert Seat.objects.filter(identity="", person=None, active=True).count() == 2
    assert not Event.objects.filter(kind="orders").exists()
    assert not Notice.objects.filter(kind="confirmed").exists()
    assert not Job.objects.filter(payload__order=hold["id"]).exists()
    assert submit()["status"] == "confirmed"
    assert Seat.objects.get(seat=9).person_id == u.id
    assert Seat.objects.get(seat=7).person_id is None
