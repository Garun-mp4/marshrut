"""Independent rehearsal, never reset existing appointments."""

import json
import os
from datetime import timedelta

from core.booking import reserve
from core.commands import command
from core.common import logged
from core.jobs import tick
from core.models import Account, Carrier, Member, Proposal, Trip, uid
from core.schedule import publish
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.test import override_settings
from django.utils.timezone import localdate, now


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("--examples", action="store_true")
        parser.add_argument("--expire-demo", type=int)
        parser.add_argument("--days", type=int, default=22)

    @transaction.atomic
    def handle(self, expire_demo, days, **opts):
        if not settings.MR_FIXTURES or os.environ.get("MR_PG_PORT", "55437") == "55437":
            raise CommandError("Используйте отдельный стенд infra/audit.py --demo")
        if expire_demo:
            t = Trip.objects.select_for_update().get(
                pk=expire_demo, demo=True, spec__rehearsal=True
            )
            p = Proposal.objects.get(request__trip=t, state="open")
            p.until = now()
            p.save(update_fields=["until"])
            p.order.expires = p.until
            p.order.save(update_fields=["expires"])
            tick()
            return
        c = Carrier.objects.get(name="Северный берег")
        source = (
            c.trip_set.filter(
                spec__stops__0__city="Астрахань", spec__stops__1__city="Кизляр"
            )
            .order_by("id")
            .first()
        )
        driver, _ = Account.objects.get_or_create(
            phone=f"7112000{days:04}", defaults=dict(name="Георгий")
        )
        Member.objects.get_or_create(carrier=c, user=driver, role="driver")
        if days < 9:
            raise CommandError("Выберите свободный день после учебного расписания")
        t = publish(
            c,
            dict(
                stops=[
                    dict(id=s["id"], time=s["at"][11:16]) for s in source.spec["stops"]
                ],
                vehicle=source.vehicle_id,
                driver=driver.pk,
                fares={"0-1": 145000},
            ),
            localdate() + timedelta(days=days),
        )
        t.spec["bus"]["quota"] = [7]
        t.spec["rehearsal"] = True
        t.save()
        reserve(
            t,
            driver,
            dict(
                a=0,
                b=1,
                items=[dict(seat=7)],
                name="Учебная бронь",
                phone="70000000000",
            ),
            "phone",
        )
        first, _ = Account.objects.get_or_create(
            phone="71110000001", defaults=dict(name="Первый")
        )
        d = dict(
            trip=t.id,
            action="join",
            a=0,
            b=1,
            count=1,
            together=False,
            bags=0,
            large=0,
            rev=t.rev,
            estimate=145000,
        )
        logged(first, uid(), "waitlist", d, lambda e: command("waitlist", first, d, e))
        if opts["examples"]:
            examples(t)
        self.stdout.write(json.dumps(dict(id=t.id, date=str(t.day), company=c.id)))


@override_settings(PREPAY=False)  # historical cash-shift fixtures
def examples(ride):
    """Use the normal transitions so sample totals can be traced to each seat."""
    from core.driver import mark
    from core.shifts import listing

    c = ride.carrier
    passenger, other, manager = [
        Account.objects.get(phone=f"7000000000{i}") for i in (0, 1, 3)
    ]

    def send(user, path, **data):
        t.refresh_from_db()
        params = dict(trip=t.pk, rev=t.rev, **data)

        def apply(event):
            if path == "stop-events":
                event.trip = t
                event.carrier = c
                return mark(t, user, params, event)
            return command(path, user, params, event)

        return logged(user, uid(), path, params, apply)

    def settle(user, action, **data):
        x = next(
            s
            for s in listing(manager, dict(carrier=c.pk))["items"]
            if s["driverId"] == t.driver_id
        )
        send(user, "shifts", action=action, id=x["id"], version=x["version"], **data)

    for days in (4, 3, 2, 1):
        t = publish(
            c,
            dict(
                stops=[
                    dict(id=s["id"], time=s["at"][11:16]) for s in ride.spec["stops"]
                ],
                vehicle=ride.vehicle_id,
                driver=other.pk if days == 3 else ride.driver_id,
                fares={"0-1": 145000},
            ),
            ride.day - timedelta(days=days),
        )
        order = send(passenger, "holds", a=0, b=1, items=[dict(seat=7)])
        send(
            passenger,
            "orders",
            order=order["id"],
            people=[
                dict(
                    seat=7,
                    self=True,
                    name="Руслан Учебный",
                    type="Паспорт",
                    number="ДЕМО",
                    country="Россия",
                    gender="М",
                    birth="1990-01-01",
                )
            ],
        )
        if days == 1:
            vehicle = c.vehicle_set.exclude(pk=t.vehicle_id).order_by("id").first()
            send(manager, "replacement", vehicle=vehicle.pk)
        elif days == 2:
            send(manager, "delay", minutes=40)
            send(manager, "delay", minutes=0)
            send(manager, "withdraw", cancelBookings=True)
        else:
            for k in (
                "arrive",
                "board",
                "paid",
                "close",
                "depart",
                "arrive",
                "exit",
                "close",
                "depart",
            ):
                extra = (
                    dict(seatId=order["first"])
                    if k in ("board", "paid", "exit")
                    else {}
                )
                if k == "paid":
                    extra["method"] = "Наличные"
                send(manager, "stop-events", kind=k, index=t.state["index"], **extra)
            if days == 3:
                settle(
                    other,
                    "submit",
                    facts={"Карта": 0, "Наличные": 135000},
                    reason="Проверить пересчёт наличных",
                )
            else:
                settle(
                    manager,
                    "approve",
                    facts={"Карта": 0, "Наличные": 145000},
                    reason="Касса сверена",
                )
                settle(
                    manager,
                    "refund",
                    charge=t.seat_set.get().charge.pk,
                    amount=15000,
                    reason="Частичный возврат после закрытия",
                )
