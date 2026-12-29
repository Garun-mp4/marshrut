from datetime import timedelta

import pytest
from django.utils.timezone import now

from .common import Fault
from .jobs import work
from .models import Job, Notice, Seat, Vehicle
from .notices import feed
from .test_acceptance import act, book, visit
from .test_acceptance import env as setup

env = setup

pytestmark = pytest.mark.django_db(transaction=True)


def test_notice_snapshot_and_jobs(env):
    t, _, m, _, other, u = env
    u.prefs = dict(sms=False, exitSoon=False)
    u.save()
    book(t, u, a=2, b=3)
    assert not Job.objects.filter(payload__action="confirmed", kind="sms").exists()
    start = Job.objects.get(payload__action="before").due
    snap = feed(u, {})["snapshot"]
    act(m, t, "delay", minutes=540, rev=3)
    assert Job.objects.get(payload__action="before").due == start + timedelta(hours=9)
    act(u, t, "notices/read", snapshot=snap)
    act(m, t, "delay", minutes=0, rev=4)
    data = feed(u, {"filter": "unread"})
    assert data["unread"] == 2 and "смену даты" in data["items"][1]["snapshot"]["text"]
    with pytest.raises(Fault):
        act(other, t, "notices/read", id=data["items"][0]["id"])
    Job.objects.filter(key__startswith="remind:").update(due=now())
    while work():
        pass
    assert Notice.objects.filter(kind="before").count() == 1
    assert not Notice.objects.filter(kind="exitSoon").exists()


def test_companion_transfer_and_refusal(env):
    t, _, m, _, v, u = env
    t.spec["bus"]["name"] = "Было"
    t.save()
    book(t, u, more=[dict(seat=8)])
    s = Seat.objects.get(seat=8)
    bus = Vehicle.objects.create(
        carrier=t.carrier, spec={**t.spec["bus"], "name": "Стало", "features": "USB"}
    )
    act(m, t, "replacement", rev=3, vehicle=bus.id)
    token = act(u, t, "traveler-link", seatId=s.id, email=v.email)
    act(v, t, "accept", **token)
    assert Notice.objects.get(recipient=v, actionable=True).seat == s
    assert not Notice.objects.filter(recipient=u, seat=s, actionable=True).exists()
    with pytest.raises(Fault):
        act(u, t, "decision", seatId=s.id, accept=True, new=8, rev=4)
    act(v, t, "decision", seatId=s.id, accept=False, new=8, rev=4, key="refuse")
    act(v, t, "decision", seatId=s.id, accept=False, new=8, rev=4, key="refuse")
    assert not feed(v, {"filter": "reply"})["items"]
    act(m, t, "replacement", abort=True, rev=6)
    with pytest.raises(Fault):
        act(v, t, "decision", seatId=s.id, accept=True, new=8, rev=4)
    assert Seat.objects.get(pk=s.pk, active=True).seat == 8
    assert not Notice.objects.filter(recipient=v, seat__seat=7).exists()


def test_reconciliation_and_corrections(env):
    from .models import Movement, Shift
    from .shifts import listing

    t, d, m, _, r, u = env
    h = book(t, u, bags=1, more=[dict(seat=8)])
    a = h["first"]
    b = Seat.objects.get(seat=8).id
    visit(t, m, "arrive")
    for seat in (a, b):
        visit(t, m, "board", seatId=seat)
    visit(t, m, "paid", seatId=a, method="Наличные", amount=70000)
    visit(t, m, "undo", seatId=a, field="paid", reason="Ошибка")
    visit(t, m, "paid", seatId=a, method="Наличные", amount=70000)
    visit(t, m, "paid", seatId=b, method="Карта")

    def shift():
        return listing(m, dict(carrier=t.carrier_id))["items"][-1]

    first = shift()
    assert first["current"]["net"] == 130000
    assert first["current"]["charged"] == 130000
    assert first["current"]["money"]["Наличные"]["returned"] == 0
    with pytest.raises(Fault):
        act(d, t, "shifts", action="close", version=first["version"], id=first["id"])
    act(m, t, "extend", seatId=a, b=3, price=70000, seat=7, consent=True)
    t.refresh_from_db()
    act(m, t, "assign", driver=r.pk, reason="Передача", rev=t.rev)
    with pytest.raises(Fault):
        act(
            m,
            t,
            "shifts",
            action="refund",
            id=first["id"],
            version=first["version"],
            reason="Старое окно",
        )
    charge = Seat.objects.get(pk=a).charge

    def change(who, action, **kw):
        return act(
            who,
            t,
            "shifts",
            id=first["id"],
            action=action,
            version=shift()["version"],
            reason="Проверено",
            **kw,
        )

    change(m, "refund", charge=charge.pk, amount=10000)
    assert shift()["current"]["net"] == 120000
    assert shift()["current"]["money"]["Наличные"]["returned"] == 10000
    with pytest.raises(Fault):
        change(d, "submit", facts={"Карта": 60000})
    facts = {"Карта": 60000, "Наличные": 50000}
    change(d, "submit", facts=facts)
    assert shift()["report"]["delta"]["Наличные"] == -10000
    with pytest.raises(Fault):
        change(r, "approve", facts=facts)
    change(m, "approve", facts=facts)
    old = shift()["report"]
    change(m, "refund", charge=charge.pk, amount=10000)
    assert shift()["report"] == old and shift()["current"]["net"] == 110000
    assert Movement.objects.filter(detail__late=True).count() == 1
    visit(t, m, "close")
    visit(t, m, "depart")
    visit(t, m, "arrive")
    ext = Seat.objects.get(order__source="extension")
    visit(t, m, "exit", seatId=a)
    visit(t, m, "board", seatId=ext.pk)
    visit(t, m, "paid", seatId=ext.pk)
    assert Shift.objects.count() == 2
    assert ext.charge.fare == 70000 and ext.charge.method == "Не указан"


def join(t, u, count=1, bags=0):
    t.refresh_from_db()
    return act(
        u,
        t,
        "waitlist",
        action="join",
        rev=t.rev,
        a=0,
        b=1,
        count=count,
        together=count > 1,
        bags=bags,
        large=0,
        estimate=60000 * count + 10000 * bags,
    )["id"]


def test_queue_expiry_competition_and_checkout(env, monkeypatch):
    from .jobs import tick
    from .models import Order, Proposal, Request
    from .public import search
    from .test_acceptance import race

    t, d, m, first, second, u = env
    t.spec["bus"]["quota"] = [7]
    t.save()
    h = book(t, u)
    result = search(
        {"from": "Махачкала", "to": "Кизляр", "date": str(t.day), "includeFull": "1"},
        None,
    )
    assert len(result["unavailable"]) == 1 and not result["items"]
    a = join(t, first)
    with pytest.raises(Fault):
        join(t, first)
    b = join(t, second)
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    one = Proposal.objects.get()
    assert (
        one.request_id == a and Notice.objects.get(actionable=True).recipient == first
    )
    assert Seat.objects.filter(active=True).count() == 1
    future = one.until + timedelta(seconds=1)
    for module in ["waitlist", "booking", "jobs"]:
        monkeypatch.setattr("core." + module + ".now", lambda: future)
    result = race(3, lambda i: tick() if i < 2 else book(t, u))
    assert result[2][0] == "SEAT_TAKEN"
    p = Proposal.objects.get(state="open")
    assert p.request_id == b and Request.objects.get(id=a).state == "ended"
    assert Notice.objects.get(actionable=True).recipient == second
    t.refresh_from_db()
    data = dict(
        order=p.order_id,
        total=60000,
        rev=t.rev,
        people=[
            dict(
                name="Тест Два",
                type="Паспорт",
                birth="2000-01-01",
                country="Россия",
                gender="М",
                number="TEST",
                seat=7,
                self=True,
            )
        ],
    )
    with pytest.raises(Fault):
        act(first, t, "orders", **data)

    def buy(i):
        return act(second, t, "orders", **data)

    assert sum(isinstance(x, dict) for x, _ in race(2, buy)) == 1
    assert Order.objects.get(status="confirmed").pk == p.order_id
    assert not Notice.objects.filter(actionable=True).exists()
    assert Seat.objects.filter(active=True).count() == 1
    assert book(t, u, 1, 3)["status"] == "confirmed"
    with pytest.raises(Fault):
        book(t, u, b=3)


def test_adjacent_group_priority_and_cancel(env):
    from .models import Proposal, Request

    t, d, m, first, second, u = env
    t.spec["bus"]["quota"] = [7, 8]
    t.save()
    h = book(t, u, more=[dict(seat=8)])
    a = join(t, first, 2, 3)
    b = join(t, second)
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    assert Proposal.objects.get().request_id == b
    assert Request.objects.get(pk=a).state == "queued"
    act(
        u,
        t,
        "cancel",
        seatId=Seat.objects.get(order_id=h["id"], seat=8).id,
        reason="Отмена",
    )
    act(second, t, "waitlist", action="decline", id=b)
    p = Proposal.objects.get(state="open")
    assert (
        p.request_id == a
        and p.detail["numbers"] == [7, 8]
        and p.detail["total"] == 150000
    )
    t.refresh_from_db()
    act(m, t, "withdraw", rev=t.rev, cancelBookings=True)
    assert not Proposal.objects.filter(state="open").exists()
    assert not Seat.objects.filter(active=True).exists()


def test_migration_old_paid_rows():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    loader = MigrationExecutor(connection)
    latest = loader.loader.graph.leaf_nodes()
    old = [("core", "0002_account_pin_hash_member_workspace_driverphoto")]
    loader.migrate(old)
    try:
        historical = loader.loader.project_state(old).apps

        def table(name):
            return historical.get_model("core", name).objects

        c = table("Carrier").create(name="Архив")
        u = table("Account").create(phone="71110000111")
        membership = table("Member").create(
            carrier=c, user=u, role="dispatch", editor=True
        )
        invitation = table("Invite").create(
            carrier=c, phone=u.phone, role="driver", until=now() + timedelta(days=1)
        )
        unknown = table("Invite").create(
            carrier=c,
            phone="70011122233",
            role="driver",
            until=now() + timedelta(days=1),
        )
        bus = table("Vehicle").create(carrier=c)
        t = table("Trip").create(
            carrier=c,
            driver=u,
            vehicle=bus,
            day=now().date(),
            start=now(),
            end=now(),
            spec={"bus": {}},
            state={"phase": "done"},
        )
        o = table("Order").create(trip=t, buyer=u, status="confirmed")
        s = table("Seat").create(
            order=o, trip=t, seat=7, span=(0, 1), fare=10101, state={"paid": True}
        )
    finally:
        MigrationExecutor(connection).migrate(latest)
    s = Seat.objects.get(pk=s.pk)
    from .models import Invite, Member

    assert s.state == {"paid": True}
    assert (
        s.order.buyer_id == u.id
        and s.trip.driver_id == u.id
        and s.trip.carrier_id == c.id
    )
    assert Member.objects.filter(
        pk=membership.pk, user_id=u.id, carrier_id=c.id, editor=True, role="dispatch"
    ).exists()
    assert Invite.objects.get(pk=invitation.pk).recipient_id == u.id
    assert Invite.objects.get(pk=unknown.pk).recipient_id is None
    assert s.order.buyer.phone == u.phone and not s.order.buyer.email
    m = s.charge.movement_set.get()
    assert (
        m.method == "Не указан"
        and m.amount == 10101
        and m.at is None
        and m.author is None
    )


def test_direct_close_duplicate_and_wrong_device(env):
    from .models import Shift
    from .shifts import listing
    from .test_acceptance import loaded

    t, d, m, _, _, u = env
    h = book(t, u, b=3)
    loaded(t, d)
    seq = 0

    def op(k, **extra):
        nonlocal seq
        seq += 1
        visit(t, d, k, assignment=1, device="device", seq=seq, **extra)

    for i in range(4):
        op("arrive")
        if i == 0:
            op("board", seatId=h["first"])
            op("paid", seatId=h["first"], amount=120000, method="Карта")
        if i == 3:
            op("exit", seatId=h["first"])
        op("close")
        op("depart")
    s = listing(d, dict(carrier=t.carrier_id, mine="1", device="device"))["items"][0]
    body = dict(
        id=s["id"],
        version=s["version"],
        action="close",
        facts={"Карта": 120000, "Наличные": 0},
        synced=True,
    )
    with pytest.raises(Fault):
        act(d, t, "shifts", device="old", **body)
    for _ in range(2):
        act(d, t, "shifts", device="device", key="close", **body)
    assert Shift.objects.get().closed_by_id == d.id
    d.member_set.update(active=False)
    with pytest.raises(Fault):
        listing(d, dict(carrier=t.carrier_id, mine="1"))
    assert (
        listing(m, dict(carrier=t.carrier_id))["items"][0]["report"]["current"]["net"]
        == 120000
    )


def test_notice_bulk_paging_cancel_and_refund(env, django_assert_num_queries):
    t, d, m, _, _, u = env
    h = book(t, u)
    for n in range(29):
        t.refresh_from_db()
        act(m, t, "delay", rev=t.rev, minutes=n + 1)
    with django_assert_num_queries(3):
        page = feed(u, {})
    assert page["more"] and len(page["items"]) == 25
    assert len(feed(u, dict(before=page["items"][-1]["id"]))["items"]) == 5
    visit(t, m, "ticket", seatId=h["first"])
    visit(t, m, "paid", seatId=h["first"], method="Наличные")
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    assert "запрошен" in feed(u, {})["items"][0]["snapshot"]["title"]
    act(m, t, "return-ticket", seatId=h["first"], reason="Да")
    from .shifts import listing

    report = listing(m, dict(carrier=t.carrier_id))["items"][0]
    assert report["current"]["pending"] == 60000
    assert "одобрен" in feed(u, {})["items"][0]["snapshot"]["title"]
    h = book(t, u, n=8)
    t.refresh_from_db()
    act(m, t, "withdraw", rev=t.rev, cancelBookings=True)
    assert Notice.objects.filter(
        kind="withdraw", recipient=u, seat_id=h["first"]
    ).exists()


def test_offer_for_road_receipt_and_replacement_quota(env):
    from .models import Order, Proposal, Request
    from .test_acceptance import loaded

    t, d, m, _, v, u = env
    t.spec["bus"]["quota"] = [7]
    t.save()
    h = book(t, u)
    request = join(t, v)
    act(m, t, "flags", pause=True, rev=3)
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    assert not Proposal.objects.exists()
    loaded(t, d)
    t.refresh_from_db()
    visit(t, m, "ready", reason="Сверено")
    t.refresh_from_db()
    act(m, t, "flags", pause=False, rev=t.rev)
    p = Proposal.objects.get(request_id=request)
    t.refresh_from_db()
    result = act(
        v,
        t,
        "orders",
        rev=t.rev,
        total=60000,
        order=p.order_id,
        people=[
            dict(
                seat=7,
                self=True,
                name="Тест Тестов",
                type="Паспорт",
                number="DEMO",
                birth="2000-01-01",
                gender="М",
                country="Россия",
            )
        ],
    )
    assert result["status"] == "waiting" and not result["code"]
    assert Request.objects.get(id=request).state == "accepted"
    manifest = loaded(t, d)
    assert manifest["state"]["waiting"] == [p.order_id]
    act(
        d,
        t,
        "manifest-receipts",
        device="device",
        assignment=1,
        rev=manifest["rev"],
        order=p.order_id,
    )
    assert Order.objects.get(pk=p.order_id).status == "confirmed"
    assert Notice.objects.filter(recipient=v, kind="confirmed").count() == 1


def test_recheck_waiting_on_vehicle_and_quota(env):
    from .models import Request

    t, d, m, _, v, u = env
    t.spec["bus"]["quota"] = [7, 8]
    t.spec["bus"]["name"] = "Старый"
    t.save()
    h = book(t, u)
    key = join(t, v, 2)
    bus = Vehicle.objects.create(
        carrier=t.carrier,
        spec={**t.spec["bus"], "name": "Новый", "quota": [7], "rows": [[7, -1, 8]]},
    )
    act(m, t, "replacement", rev=3, vehicle=bus.pk)
    act(u, t, "decision", seatId=h["first"], new=7, accept=True, rev=4)
    act(m, t, "replacement", rev=5, apply=True)
    assert Request.objects.get(id=key).state == "ended"
    assert Notice.objects.filter(
        recipient=v, kind="wait", snapshot__text__icontains="схема"
    ).exists()
    assert Notice.objects.filter(
        recipient=u, kind="vehicle", snapshot__text__icontains="Старый → Новый"
    ).exists()


def test_edit_cancel_and_cross_carrier(env):
    from .models import Account, Carrier, Member, Request
    from .shifts import listing as shifts
    from .waitlist import listing

    t, d, m, _, v, u = env
    t.spec["bus"]["quota"] = [7, 8]
    t.save()
    book(t, u, more=[dict(seat=8)])
    old = join(t, v, 2)
    with pytest.raises(Fault):
        listing(u, dict(id=old))
    t.refresh_from_db()
    new = act(
        v,
        t,
        "waitlist",
        id=old,
        action="edit",
        rev=t.rev,
        count=1,
        bags=0,
        large=0,
        together=False,
        estimate=60000,
        a=0,
        b=1,
    )["id"]
    assert Request.objects.get(id=old).state == "removed"
    act(v, t, "waitlist", action="cancel", id=new)
    assert not Request.objects.filter(state="queued").exists()
    visit(t, m, "arrive")
    c = Carrier.objects.create(name="Другая")
    user = Account.objects.create(phone="71234567890")
    Member.objects.create(user=user, carrier=c, role="owner")
    with pytest.raises(Fault):
        shifts(user, dict(carrier=t.carrier_id))


def test_methods_no_show_and_constant_queries(env, django_assert_num_queries):
    from .models import Movement
    from .shifts import listing

    t, d, m, _, _, u = env
    t.spec["bus"]["payments"] = "Карта"
    t.save()
    one = book(t, u, more=[dict(seat=8)])
    phone = act(
        m,
        t,
        "phone-orders",
        a=0,
        b=1,
        items=[dict(seat=9, bags=1)],
        name="Учебный",
        phone=u.phone,
    )
    visit(t, m, "arrive")
    visit(t, m, "board", seatId=one["first"])
    with pytest.raises(Fault):
        visit(t, m, "paid", seatId=one["first"], method="Наличные")
    visit(t, m, "board", seatId=phone["first"])
    visit(t, m, "paid", seatId=phone["first"], method="Карта")
    visit(t, m, "close")
    visit(t, m, "absent", seatId=Seat.objects.get(seat=8).pk)
    with django_assert_num_queries(6):
        item = listing(m, dict(carrier=t.carrier_id))["items"][0]
    x = item["current"]
    assert x["net"] == 70000 and x["charged"] == 130000 and x["unpaid"] == 60000
    assert list(x["money"]) == ["Карта"] and Movement.objects.count() == 1
    assert any(
        l["state"] == "Неявка" and not l["charged"] for l in x["trips"][0]["lines"]
    )


def test_stop_and_driver_notice_during_simulator_failure(env):
    from .jobs import work
    from .models import Trip
    from .notices import publish

    t, d, m, _, v, u = env
    book(t, u)
    t.carrier.config["sms"] = "reject"
    t.carrier.save()
    act(
        m,
        t,
        "point",
        index=0,
        rev=3,
        address="Новый адрес",
        landmark="рядом +7 111 000-00-00",
        coords=[],
    )
    act(m, t, "assign", driver=v.id, reason="Подмена", rev=4)
    while work():
        pass
    point = Notice.objects.get(kind="point")
    assert (
        "Демо → Новый адрес" in point.snapshot["text"]
        and "111" not in point.snapshot["text"]
    )
    assert Job.objects.filter(kind="sms", state="failed").exists()
    assert Notice.objects.filter(recipient=u, kind="assign").count() == 1
    publish(
        Trip.objects.get(pk=t.pk),
        "point",
        point.source.rsplit(":", 1)[0],
        {},
        old=dict(index=0, address="Повтор"),
    )
    assert Notice.objects.get(kind="point").snapshot == point.snapshot


def test_queue_cutoff_and_history(env, django_assert_num_queries):
    from .models import Proposal
    from .public import query
    from .waitlist import listing

    t, d, m, _, v, u = env
    t.spec["bus"]["quota"] = [7]
    t.spec["bus"]["cutoff"] = 15
    t.save()
    h = book(t, u)
    for _ in range(4):
        old = join(t, v)
        act(v, t, "waitlist", action="cancel", id=old)
    active = join(t, v)
    act(u, t, "cancel", seatId=h["first"], reason="Отмена")
    with django_assert_num_queries(1):
        assert len(listing(v, {})["items"]) == 5
    assert not query("orders", {}, v)
    act(v, t, "waitlist", action="decline", id=active)
    assert not query("orders", {}, v) and Proposal.objects.get().ended


def test_read_all_excludes_earlier_id_committed_later(env):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    from django.db import connections, transaction

    t, _, _, _, _, u = env
    inserted = Event()
    release = Event()

    def concurrent_notice():
        try:
            with transaction.atomic():
                row = Notice.objects.create(
                    trip=t, recipient=u, source="later", kind="delay"
                )
                inserted.set()
                assert release.wait(20)
                return row.pk
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=1) as pool:
        result = pool.submit(concurrent_notice)
        try:
            assert inserted.wait(20)
            seen = Notice.objects.create(
                trip=t, recipient=u, source="visible", kind="delay"
            )
            snapshot = feed(u, {})["snapshot"]
        finally:
            release.set()
        assert result.result() < seen.pk
    assert act(u, t, "notices/read", snapshot=snapshot)["changed"] == 1
    assert Notice.objects.get(read_at=None).source == "later"
