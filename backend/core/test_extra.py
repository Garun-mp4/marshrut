from datetime import timedelta

import pytest
from django.test import Client
from django.utils.timezone import now

from .common import Fault
from .jobs import tick, work
from .models import Job, Order, Seat, Vehicle
from .public import query
from .test_acceptance import act, book, loaded, next_city, visit
from .test_acceptance import env as setup_trip

env = setup_trip
pytestmark = pytest.mark.django_db(transaction=True)


def test_late_wait_never_revives(env):
    t, d, m, *_, u = env
    next_city(t, m)
    loaded(t, d)
    h = book(t, u, 1, 3)
    snap = loaded(t, d)
    Order.objects.filter(pk=h["id"]).update(expires=now() - timedelta(seconds=5))
    tick()
    with pytest.raises(Fault):
        act(
            d,
            t,
            "manifest-receipts",
            device="device",
            order=h["id"],
            rev=snap["rev"],
            assignment=1,
        )
    assert Order.objects.get(pk=h["id"]).status == "expired"
    assert not Seat.objects.get().active


def test_full_transfer_and_handover(env):
    t, d, m, *_, u = env
    h = book(t, u, bags=1)
    v = Vehicle.objects.create(
        carrier=t.carrier,
        spec={
            **t.spec["bus"],
            "rows": [[1, 2, -1, 3], [4, 5, -1, 6], [7, 8, 9, 10]],
            "quota": list(range(1, 11)),
            "name": "Резерв",
        },
    )
    act(m, t, "replacement", vehicle=v.pk, rev=3)
    act(u, t, "decision", seatId=h["first"], new=7, accept=True)
    act(m, t, "replacement", apply=True, rev=5)
    t.refresh_from_db()
    assert t.vehicle == v and Seat.objects.get().active
    snap = loaded(t, d)
    with pytest.raises(Fault):
        act(m, t, "resume", reason="Проверено", rev=t.rev)
    act(d, t, "ack", rev=snap["rev"], assignment=1, device="device")
    act(m, t, "resume", reason="Проверено", rev=t.rev)
    book(t, u, n=8)


def test_cancel_after_ticket(env):
    t, d, m, *_, u = env
    h = book(t, u)
    visit(t, m, "ticket", seatId=h["first"])
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    with pytest.raises(Fault):
        book(t, u)
    act(m, t, "return-ticket", seatId=h["first"], reason="Билет возвращён")
    book(t, u)


def test_companion_only_own_seat(env):
    t, d, m, o, r, u = env
    inv = act(u, t, "companion", phone=r.phone)
    person = dict(
        name="Тест Тестов",
        type="паспорт",
        birth="2000-01-01",
        country="Россия",
        gender="М",
        number="DOC-SENSITIVE",
    )
    act(r, t, "accept", identity=person, **inv)
    hold = book(t, u, more=[dict(seat=8)], submit=False)
    act(
        u,
        t,
        "orders",
        order=hold["id"],
        people=[dict(person, seat=7, self=True, save=True), dict(seat=8, **inv)],
    )
    view = query("orders/" + hold["id"], {}, r)
    assert len(view["people"]) == 1 and view["people"][0]["seat"] == 8
    with pytest.raises(Fault):
        act(r, t, "cancel", seatId=hold["first"], reason="Нет прав")
    act(r, t, "cancel", seatId=view["people"][0]["id"], reason="Не еду")
    assert Seat.objects.get(seat=7).active


def test_receipt_delayed_then_duplicate(env):
    t, d, m, o, r, u = env
    act(o, t, "company/settings", carrier=t.carrier_id, ticket="delay")
    work()
    job = Job.objects.get(kind="ticket")
    assert job.state == "waiting"
    act(o, t, "company/settings", carrier=t.carrier_id, ticket="duplicate")
    job.due = now()
    job.save()
    work()
    job.refresh_from_db()
    assert job.payload["duplicateIgnored"] and job.attempts == 2


def test_change_phone(env):
    t, d, m, o, r, u = env
    c = Client()

    def post(path, **data):
        return c.post(
            "/api/v1/auth/" + path,
            {"device": "abc", **data},
            content_type="application/json",
        ).json()

    challenge = post("challenges", phone=u.phone)
    post("verify", id=challenge["id"], code=challenge["demo"])
    old = post("challenges", phone=u.phone)
    new = post("challenges", phone="70000009999")
    result = post(
        "change", id=new["id"], code=new["demo"], old=old["id"], oldCode=old["demo"]
    )
    u.refresh_from_db()
    assert u.epoch == 2 and u.phone == "70000009999" and result["id"] == u.id


def test_phone_and_expiring_block(env):
    t, d, m, o, r, u = env
    h = act(
        m, t, "blocks", reason="Проверка", minutes=10, a=0, b=1, items=[dict(seat=7)]
    )
    with pytest.raises(Fault):
        book(t, u)
    Order.objects.filter(pk=h["id"]).update(expires=now() - timedelta(seconds=1))
    book(t, u)
    assert Seat.objects.filter(active=True).count() == 1
