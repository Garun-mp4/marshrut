from datetime import timedelta
from importlib import import_module

import pytest
from django.apps import apps
from django.db import connection, transaction
from django.utils.timezone import now

from . import booking, jobs
from .common import Fault
from .driver import manifest
from .models import Job, Notice, Order, Seat
from .public import card
from .test_acceptance import act, book, loaded, next_city
from .test_acceptance import env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def departure(t, delta, index=0):
    at = now() + delta
    t.spec["stops"][index]["at"] = at.isoformat()
    t.save(update_fields=["spec"])
    return at


def drain():
    while jobs.work():
        pass


def test_reminder_boundary_and_reply(env, monkeypatch):
    t, driver, *_, u = env
    at = departure(t, timedelta(hours=25))
    h = book(t, u)
    order = Order.objects.get(pk=h["id"])
    assert card(order, u)["people"][0]["attendance"] == "later"
    assert "За сутки" in Notice.objects.get(kind="confirmed").snapshot["text"]
    path = f"orders/{order.pk}/attendance"
    with pytest.raises(Fault):
        act(u, t, path, seatId=h["first"])
    drain()
    assert not Notice.objects.filter(kind="tripReminder").exists()
    due = at - timedelta(days=1)
    assert Job.objects.get(payload__action="tripReminder").due == due
    monkeypatch.setattr(booking, "now", lambda: due)
    monkeypatch.setattr(jobs, "now", lambda: due)
    drain()
    drain()
    reminder = Notice.objects.get(kind="tripReminder")
    assert (reminder.recipient, reminder.order_id, reminder.seat_id) == (
        u,
        order.pk,
        h["first"],
    )
    assert card(order, u)["people"][0]["attendance"] == "ask"
    assert Seat.objects.get().active
    act(u, t, path, seatId=h["first"])
    assert card(order, u)["people"][0]["coming"]
    assert card(order, u)["people"][0]["attendance"] is None
    with transaction.atomic():
        t.refresh_from_db()
        assert manifest(t, driver, "test")["people"][0]["coming"]


@pytest.mark.parametrize("hours", [2, 24])
def test_last_day_group_auto_confirm(env, hours):
    t, *_, u = env
    departure(t, timedelta(hours=hours))
    h = book(t, u, more=[{"seat": 8}])
    assert Seat.objects.filter(state__coming=True).count() == 2
    assert not Job.objects.filter(payload__action="tripReminder").exists()
    assert Job.objects.filter(payload__action="before").count() == 2
    assert "Поездка подтверждена" in Notice.objects.first().snapshot["text"]
    act(u, t, f"orders/{h['id']}/cancel", seatId=h["first"], reason="Планы изменились")
    assert Seat.objects.get(active=True).seat == 8


def test_delayed_boarding_and_cancelled_seat(env, monkeypatch):
    t, _, manager, *_, u = env
    departure(t, timedelta(hours=8))
    at = departure(t, timedelta(hours=27), 1)
    h = book(t, u, a=1, b=3, more=[{"seat": 8}])
    assert not Seat.objects.filter(state__coming=True).exists()
    act(manager, t, "delay", minutes=60, rev=3)
    due = at - timedelta(hours=23)
    assert Job.objects.filter(payload__action="tripReminder", due=due).count() == 2
    act(u, t, f"orders/{h['id']}/cancel", seatId=h["first"], reason="Отмена")
    monkeypatch.setattr(booking, "now", lambda: due)
    monkeypatch.setattr(jobs, "now", lambda: due)
    drain()
    assert Notice.objects.get(kind="tripReminder").seat.seat == 8


def test_backfill_existing_reminders_once(env):
    t, *_, u = env
    at = departure(t, timedelta(days=2))
    book(t, u)
    reminders = Job.objects.filter(payload__action="tripReminder")
    reminders.delete()
    migrate = import_module("core.migrations.0006_trip_reminders").schedule_existing
    with connection.schema_editor() as editor:
        migrate(apps, editor)
        migrate(apps, editor)
    assert reminders.get().due == at - timedelta(days=1)


def test_road_booking_waits_for_driver_before_auto_confirmation(env):
    t, driver, manager, *_, u = env
    departure(t, timedelta(hours=6), 1)
    next_city(t, manager)
    loaded(t, driver)
    h = book(t, u, 1, 3)
    assert h["status"] == "waiting"
    assert not Seat.objects.get(pk=h["first"]).state.get("coming")
    snap = loaded(t, driver)
    act(
        driver,
        t,
        "manifest-receipts",
        rev=snap["rev"],
        assignment=1,
        device="device",
        order=h["id"],
    )
    seat = Seat.objects.get(pk=h["first"])
    assert seat.state["coming"] and seat.person == u and seat.identity
    assert not Job.objects.filter(payload__action="tripReminder").exists()
