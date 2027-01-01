"""Дополнительные критерии приёмки MARSHRUT. Только тестовая PostgreSQL."""

from datetime import timedelta

import pytest
from django.utils.timezone import now

from .common import Fault, local
from .models import Event, Job, Order, Seat, Vehicle
from .public import query, search
from .test_acceptance import act, book, race, visit
from .test_acceptance import env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def boarded(t, m, u, bags=0):
    seat = book(t, u, bags=bags)["first"]
    visit(t, m, "arrive")
    visit(t, m, "board", seatId=seat)
    visit(t, m, "close")
    visit(t, m, "depart")
    visit(t, m, "arrive")
    return seat


def test_group_order_stable_after_update(env):
    t, *_, u = env
    group = book(t, u, n=8, bags=1, more=[dict(seat=7, bags=0)])
    Seat.objects.filter(pk=group["first"]).update(active=True)
    for result in (query(f"orders/{group['id']}", {}, u), query("orders", {}, u)[0]):
        assert result["first"] == group["first"]
        assert [(p["seat"], p["units"], p["mine"]) for p in result["people"]] == [
            (8, 1, True),
            (7, 0, False),
        ]


def test_profile_order_beyond_history_limit(env):
    t, other, *_, u = env
    active = book(t, u)
    Order.objects.bulk_create(
        [Order(trip=t, buyer=u, status="cancelled") for _ in range(40)]
    )
    assert [o["id"] for o in query("orders", {"active": "1"}, u)] == [active["id"]]
    assert not query("orders", {"active": "1"}, other)
    t.state["phase"] = "done"
    t.save(update_fields=["state"])
    assert not query("orders", {"active": "1"}, u)


def test_order_summaries_include_old_bookings_without_other_seats(
    env, django_assert_num_queries
):
    t, other, _, _, companion, u = env
    active = book(t, u, more=[{"seat": 8}])
    Seat.objects.filter(seat=8).update(person=companion)
    past = Order.objects.bulk_create(
        [
            Order(
                trip=t,
                buyer=u,
                status="cancelled",
                code=f"C{i}",
                detail={"a": 0, "b": 1},
            )
            for i in range(40)
        ]
    )
    Seat.objects.bulk_create(
        [Seat(trip=t, order=o, seat=7, span=(0, 1), active=False) for o in past]
    )
    with django_assert_num_queries(2):
        summaries = query("orders", {"summary": "1"}, u)
    assert len(summaries) == 41
    assert summaries[-1]["id"] == active["id"]
    assert [s["seat"] for s in summaries[-1]["people"]] == [7, 8]
    assert not query("orders", {"summary": "1"}, other)
    [visible] = query("orders", {"summary": "1"}, companion)
    assert [s["seat"] for s in visible["people"]] == [8]
    assert visible["total"] == Seat.objects.get(seat=8).fare
    assert "code" not in visible["people"][0]


def test_exit_after_close(env):
    t, _, m, *_, u = env
    sid = boarded(t, m, u, 1)
    visit(t, m, "close")
    visit(t, m, "exit", seatId=sid)
    visit(t, m, "bag", seatId=sid)
    visit(t, m, "depart")
    assert Seat.objects.get().state["bag"]


def test_single_extension(env):
    t, _, m, *_, u = env
    sid = boarded(t, m, u)
    act(m, t, "extend", seatId=sid, b=3, price=70000, seat=8, consent=True)
    with pytest.raises(Fault):
        act(m, t, "extend", seatId=sid, b=3, price=70000, seat=9, consent=True)
    assert Order.objects.filter(source="extension").count() == 1


def test_undo_board_after_departure(env):
    t, _, m, *_, u = env
    sid = boarded(t, m, u)
    with pytest.raises(Fault):
        visit(t, m, "undo", field="board", seatId=sid, reason="Исправление")


def test_no_show_status(env):
    t, _, m, *_, u = env
    h = book(t, u)
    visit(t, m, "arrive")
    visit(t, m, "close")
    visit(t, m, "absent", seatId=h["first"])
    card = query("orders/" + h["id"], {}, u)
    assert card["status"] == "absent" and card["total"] == 0


def test_back_releases_only_an_unsubmitted_hold(env):
    t, *_, u = env

    def back(order):
        act(
            u,
            t,
            "orders/" + order["id"] + "/cancel",
            seatId=order["first"],
            reason="Изменение выбора",
            holdOnly=True,
        )

    back(book(t, u, more=[{"seat": 8}], submit=False))
    assert not Seat.objects.filter(active=True).exists()
    confirmed = book(t, u)
    with pytest.raises(Fault):
        back(confirmed)
    assert Seat.objects.get(pk=confirmed["first"]).active


def test_order_path_must_match(env):
    t, _, m, *_, u = env
    one, two = book(t, u), book(t, u, n=8)
    with pytest.raises(Fault):
        act(
            u,
            t,
            "orders/" + one["id"] + "/cancel",
            seatId=two["first"],
            reason="Отмена",
        )
    assert Seat.objects.filter(active=True).count() == 2


def test_companion_only_own_first(env):
    t, d, m, o, r, u = env
    h = book(t, u, more=[dict(seat=8)])
    two = Seat.objects.get(seat=8)
    two.person = r
    two.save()
    view = query("orders/" + h["id"], {}, r)
    assert view.get("first", two.pk) == two.pk


def test_no_stale_decision(env):
    t, _, m, *_, u = env
    h = book(t, u)
    for name in ("А", "Б"):
        v = Vehicle.objects.create(
            carrier=t.carrier, spec={**t.spec["bus"], "features": name, "name": name}
        )
        t.refresh_from_db()
        act(m, t, "replacement", vehicle=v.pk, rev=t.rev)
    with pytest.raises(Fault):
        act(u, t, "decision", seatId=h["first"], new=7, accept=True, rev=4)


def test_empty_device_cannot_ack(env):
    t, d, _, *rest = env
    with pytest.raises(Fault):
        act(d, t, "ack", rev=t.rev, assignment=t.assignment, device="")


def test_assignment_remains_stopped_after_abort(env):
    t, d, m, o, r, u = env
    v = Vehicle.objects.create(
        carrier=t.carrier, spec={**t.spec["bus"], "name": "Замена"}
    )
    act(m, t, "replacement", vehicle=v.pk, rev=1)
    act(m, t, "assign", driver=r.pk, reason="Передача", rev=2)
    act(m, t, "replacement", abort=True, rev=3)
    with pytest.raises(Fault):
        book(t, u)


def test_stale_dispatch_mark(env):
    t, d, m, *_, u = env
    h = book(t, u)
    with pytest.raises(Fault):
        act(m, t, "sync", kind="paid", seatId=h["first"], rev=1, index=0)


def test_separate_baggage_limits(env):
    t, d, m, o, r, u = env
    for field in ("mass", "units"):
        t.refresh_from_db()
        t.spec["bus"].update(mass=90000, units=9)
        t.spec["bus"][field] = 10000 if field == "mass" else 1
        t.save()
        results = race(
            3, lambda i: book(t, [o, r, u][i], n=i + 1, bags=1, submit=False)
        )
        assert sum(x == "BAG_LIMIT" for x, _ in results) == 2
        win = Seat.objects.get(active=True)
        assert (win.mass, win.units, win.fare) == (10000, 1, 70000)
        assert Event.objects.filter(kind="holds").count() == Order.objects.count()
        act(win.order.buyer, t, "cancel", seatId=win.id, reason="Повтор")
    assert not Seat.objects.filter(active=True).exists()


def test_expired_on_confirmation(env):
    t, d, m, o, r, u = env
    h = book(t, u, submit=False)
    Order.objects.update(expires=now())
    with pytest.raises(Fault):
        act(u, t, "orders", order=h["id"], people=[])
    book(t, u)
    assert Seat.objects.filter(active=True).count() == 1
    assert Event.objects.filter(kind="expired").count() == 1


def test_delay_past_midnight(env):
    t, d, m, *_, u = env
    act(m, t, "delay", minutes=540, rev=1)
    day = str(t.day + timedelta(days=1))
    found = search({"from": "Кизляр", "to": "Астрахань", "date": day}, None)
    assert len(found["items"]) == 2
    last = found["items"][-1]
    departure = local(last["stops"][last["a"]], last["delay"])
    criteria = {
        "from": "Кизляр",
        "to": "Астрахань",
        "after": int(departure.timestamp() * 1000),
    }
    assert not search({**criteria, "date": day}, None)["items"]
    assert not search({**criteria, "date": str(t.day)}, None)["nearest"]
    nearest = search({"from": "Кизляр", "to": "Астрахань", "date": str(t.day)}, None)
    assert nearest["nearest"] == [day]
    book(t, u, 1, 3)
    assert not search(
        {"from": "Кизляр", "to": "Астрахань", "date": str(t.day), "count": 13}, None
    )["nearest"]


def test_driver_removed_closes_new_sales(env):
    t, d, m, o, *_, u = env
    h = book(t, u)
    act(o, t, "company/revoke", carrier=t.carrier_id, id=d.member_set.get().pk)
    with pytest.raises(Fault):
        book(t, u, n=8)
    assert Seat.objects.get(pk=h["first"]).active


def test_group_cargo_and_replay(env):
    t, d, m, o, r, u = env
    args = dict(a=0, b=3, items=[dict(seat=7, bags=1), dict(seat=8, large=1)])
    answer = act(u, t, "holds", "lost", **args)
    assert act(u, t, "holds", "lost", **args) == answer
    assert answer["total"] == 270000
    for a, b in [(0, 1), (1, 3), (2, 3)]:
        with pytest.raises(Fault):
            book(t, r, a, b)
    assert Seat.objects.count() == 2 and Order.objects.count() == 1
    assert Event.objects.filter(kind="holds").count() == 1
    assert not Job.objects.filter(payload__action="confirmed").exists()


@pytest.mark.parametrize("offset", [0, 17, 49])
def test_fifty_confirmed(env, offset):
    from .models import Account

    t, driver, dispatch, *_ = env
    users = Account.objects.bulk_create(
        [Account(phone=str(71501000000 + i)) for i in range(50)]
    )

    def attempt(index):
        i = (index + offset) % 50
        if not i:
            return act(
                dispatch,
                t,
                "phone-orders",
                a=0,
                b=1,
                items=[dict(seat=7, bags=1)],
                phone=driver.phone,
                name="Демо",
            )
        return book(
            t, users[i], b=3, bags=1, more=[dict(seat=8, bags=1)] if i % 2 else []
        )

    result = race(50, attempt)
    assert sum(x == "SEAT_TAKEN" for x, _ in result) == 49
    order = Order.objects.get(status="confirmed")
    parts = list(order.seat_set.order_by("seat"))
    assert [s.seat for s in parts] in ([7], [7, 8])
    assert sum(s.fare for s in parts) == len(parts) * (
        70000 if order.source == "phone" else 130000
    )
    assert all(s.active and s.mass == 10000 and s.units == 1 for s in parts)
    assert Job.objects.filter(kind="ticket", payload__action="confirmed").count() == 1
    assert Job.objects.filter(kind="sms", payload__action="confirmed").count() == 1
    assert Event.objects.count() == (1 if order.source == "phone" else 2)
    for pair in ("0-1", "0-3", "1-3", "2-3"):
        occupied = 7 in search({"pair": pair}, t.pk)["items"][0]["taken"]
        assert occupied == (order.source == "web" or pair.startswith("0-"))


def test_worker_recovers(env, monkeypatch):
    from django.db import OperationalError

    from .jobs import work
    from .management.commands import worker

    t, *_, u = env
    h = book(t, u)
    counter = []

    def interrupt():
        counter.append(1)
        if len(counter) == 1:
            raise OperationalError("temporary")
        return work()

    class StopWorker(Exception):
        pass

    def pause(seconds):
        if len(counter) > 1:
            raise StopWorker()

    monkeypatch.setattr(worker, "work", interrupt)
    monkeypatch.setattr(worker.time, "sleep", pause)
    with pytest.raises(StopWorker):
        worker.Command().handle()
    assert (
        Job.objects.filter(
            state="done", payload__order=h["id"], payload__action="confirmed"
        ).count()
        == 2
    )
    assert Seat.objects.get().active


def test_receipt_not_rewritten_on_delay(env):
    from .jobs import work

    t, _, m, *_, u = env
    book(t, u)
    j = Job.objects.get(payload__action="before")
    j.due = now()
    j.save()
    while work():
        pass
    j.refresh_from_db()
    assert j.state == "done"
    original = j.payload.copy()
    act(m, t, "delay", minutes=40, rev=3)
    j.refresh_from_db()
    assert j.payload == original


def test_contract_and_money(env):
    import json

    from django.conf import settings
    from django.test import Client
    from jsonschema import Draft7Validator

    t, d, m, *_, u = env
    t.spec["bus"]["name"] = "Автобус"
    t.save(update_fields=["spec"])
    client = Client()
    schema = json.loads(
        (settings.BASE / "docs/openapi.json").read_text(encoding="utf-8")
    )

    def verify(path, body):
        model = schema["paths"][path]["get"]["responses"]["200"]["content"][
            "application/json"
        ]["schema"]
        Draft7Validator({**model, "components": schema["components"]}).validate(body)

    verify(
        "/trips",
        client.get(
            "/api/v1/trips", {"date": str(t.day), "from": "Кизляр", "to": "Астрахань"}
        ).json(),
    )
    assert (
        client.post("/api/v1/trips", {}, content_type="application/json").status_code
        == 405
    )
    assert client.get("/api/v1/bad").status_code == 404
    with pytest.raises(Fault, match="Сумма"):
        act(u, t, "holds", a=0, b=1, items=[dict(seat=7, bags=1)], total=60000)
    assert not Order.objects.exists()
    h = book(t, u, bags=1)
    session = client.session
    session.update(dict(uid=d.pk, epoch=d.epoch))
    session.save()
    verify("/trips/{id}/manifest", client.get(f"/api/v1/trips/{t.id}/manifest").json())
    assert h["total"] == 70000


def test_trial_and_real_rating(env):
    from .models import Review
    from .public import ratings
    from .schedule import publish

    t, d, m, o, r, u = env
    c = t.carrier
    assert not c.trial and not c.until
    spec = dict(
        driver=d.pk,
        vehicle=t.vehicle_id,
        fares=t.spec["fares"],
        stops=[dict(id=x["id"], time=x["at"][11:16]) for x in t.spec["stops"]],
    )
    other = publish(c, spec, t.day + timedelta(days=1), demo=False)
    c.refresh_from_db()
    assert (
        c.until is None and c.trial is None
    )  # Only an explicit trial activation starts the clock.
    start = c.trial
    publish(c, spec, t.day + timedelta(days=2), demo=False)
    c.refresh_from_db()
    assert c.trial == start
    for trip in (other, t):
        sid = boarded(trip, m, u)
        visit(trip, m, "exit", seatId=sid)
        act(u, trip, "survey", seatId=sid, value="same")
        act(
            u,
            trip,
            "reviews",
            seatId=sid,
            score=5,
            ratings=[5, 4, 0, 0, 0, 0],
            text="Тест",
        )
        review = Review.objects.get(seat_id=sid)
        act(m, trip, "company/reply", carrier=c.id, id=review.id, text="Спасибо")
        o.admin = True
        o.save()
        act(o, trip, "admin/moderate", id=review.id, visible=True, reason="Проверено")
    result = ratings(c)
    assert (
        result["same"]
        == result["answers"]
        == result["boarded"]
        == len(result["reviews"])
        == 1
    )
    assert result["reviews"][0]["reply"] == "Спасибо"


def test_transfer_information_and_refusal(env):
    from .test_acceptance import loaded

    t, d, m, _, other, u = env
    book(t, other, n=1)
    h = book(t, u, n=7, bags=1)
    v = Vehicle.objects.create(
        carrier=t.carrier,
        spec={
            **t.spec["bus"],
            "rows": [[1, 2, -1, 3], [4, 5, -1, 6], [7, 8, 9, 10]],
            "quota": list(range(1, 11)),
            "name": "Компакт",
        },
    )
    act(m, t, "replacement", vehicle=v.pk, rev=5)
    offer = query("orders/" + h["id"], {}, u)["people"][0]["offer"]
    assert offer["vehicleName"] == "Компакт" and offer["lastRow"] and offer["row"] == 3
    assert offer["decision"] == "pending"
    assert query("orders", {"summary": "1"}, u)[0]["people"][0]["needsReply"]
    assert not query("orders", {"summary": "1"}, other)[0]["people"][0]["needsReply"]
    act(
        u,
        t,
        "offers/" + str(h["first"]) + "/decision",
        seatId=h["first"],
        rev=6,
        new=7,
        accept=False,
    )
    assert not query("orders", {"summary": "1"}, u)[0]["people"][0]["needsReply"]
    snap = loaded(t, d)
    assert [z["decision"] for z in snap["state"]["replacement"]["offers"]] == [
        "yes",
        "no",
    ]
    with pytest.raises(Fault):
        act(m, t, "replacement", rev=7, apply=True)
    act(m, t, "replacement", rev=7, abort=True)
    assert list(
        Seat.objects.filter(active=True).order_by("seat").values_list("seat", flat=True)
    ) == [1, 7]


def test_night_schedule_omissions_and_prices(env):
    from .models import Pattern
    from .schedule import generate, publish

    t, d, m, *_ = env
    day = t.day + timedelta(days=2)
    data = dict(
        driver=d.pk,
        vehicle=t.vehicle_id,
        stops=[
            dict(id=t.spec["stops"][3]["id"], time="23:30"),
            dict(id=t.spec["stops"][1]["id"], time="06:30", offset=1),
        ],
        fares={"0-1": 55000},
        days=list(range(7)),
    )
    data.update(
        {
            "from": str(day),
            "to": str(day + timedelta(days=2)),
            "except": [str(day + timedelta(days=1))],
        }
    )
    p = Pattern.objects.create(carrier=t.carrier, spec=data)
    generate(p)
    generate(p)
    assert list(p.trip_set.order_by("day").values_list("day", flat=True)) == [
        day,
        day + timedelta(days=2),
    ]
    bus = p.trip_set.get(day=day)
    assert bus.end - bus.start == timedelta(hours=8)
    with pytest.raises(Fault):
        publish(t.carrier, {**data, "fares": {"0-1": 5000.1}}, day + timedelta(days=1))
    with pytest.raises(Fault):
        publish(t.carrier, data, day)
    assert search({"date": str(day)}, None)["items"][0]["price"] == 55000


def test_delay_second_stop_until_close(env):
    from .test_acceptance import next_city

    t, d, m, *_, u = env
    old = book(t, u, 2, 3)
    act(m, t, "delay", minutes=40, rev=3)
    next_city(t, m)
    next_city(t, m)
    visit(t, m, "arrive")
    with pytest.raises(Fault):
        visit(t, m, "absent", seatId=old["first"])
    assert Seat.objects.get().active
    visit(t, m, "close")
    visit(t, m, "absent", seatId=old["first"])
    assert not Seat.objects.get().active


def test_transfer_untrustworthy_manual_choice(env):
    t, d, m, *_, u = env
    h = act(
        m, t, "phone-orders", a=0, b=1, items=[dict(seat=7)], name="Тест", phone=u.phone
    )
    v = Vehicle.objects.create(
        carrier=t.carrier, spec={**t.spec["bus"], "features": "USB", "name": "Резерв"}
    )
    act(m, t, "replacement", vehicle=v.pk, rev=2)
    with pytest.raises(Fault):
        act(
            m,
            t,
            "manual-decision",
            seatId=h["first"],
            rev=3,
            reason="Сверка",
            accept="нет",
        )


def test_outbox_transaction_and_conflict_replay(env, monkeypatch):
    from django.test import Client

    from .models import Case

    t, d, m, o, r, u = env
    with monkeypatch.context() as patch:

        def fail(*args, **kwargs):
            raise RuntimeError("interrupted")

        patch.setattr(Job.objects, "bulk_create", fail)
        with pytest.raises(RuntimeError):
            book(t, u)
    assert Order.objects.get().status == "hold" and not Seat.objects.get().identity
    assert not Job.objects.filter(payload__action="confirmed").exists()
    assert Event.objects.filter(kind="orders").count() == 0
    client = Client()
    session = client.session
    session.update(dict(uid=d.pk, epoch=1))
    session.save()
    for _ in range(2):
        response = client.post(
            "/api/v1/sync",
            dict(
                trip=t.id,
                index=0,
                kind="paid",
                seatId=1,
                assignment=1,
                device="another",
                seq=9,
            ),
            content_type="application/json",
            HTTP_IDEMPOTENCY_KEY="old",
        )
        assert response.status_code == 403
    assert Case.objects.filter(kind="Спорная отметка").count() == 1
    assert (
        len(
            [
                z
                for z in query("company", {"id": t.carrier_id}, m)["cases"]
                if z["kind"] == "Спорная отметка"
            ]
        )
        == 1
    )
