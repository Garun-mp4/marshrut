"""Round-trip the previous schema only inside pytest's disposable database."""

from datetime import timedelta

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils.timezone import now


@pytest.mark.django_db(transaction=True)
def test_preserve_legacy_relationships():
    assert connection.settings_dict["NAME"].startswith("test_")
    before = [("core", "0006_trip_reminders")]
    executor = MigrationExecutor(connection)
    latest = executor.loader.graph.leaf_nodes()
    old = executor.migrate(before).apps

    def rows(apps, model):
        return apps.get_model("core", model).objects

    try:
        owner = rows(old, "Account").create(phone="71112223344", admin=True, epoch=9)
        driver = rows(old, "Account").create(phone="71112223345", name="Анна")
        company = rows(old, "Carrier").create(name="Волга")
        rows(old, "Member").create(
            carrier=company, user=driver, role="driver", editor=True
        )
        vehicle = rows(old, "Vehicle").create(carrier=company)
        start = now()
        trip = rows(old, "Trip").create(
            carrier=company,
            driver=driver,
            vehicle=vehicle,
            day=start.date(),
            start=start,
            end=start + timedelta(hours=2),
        )
        order = rows(old, "Order").create(trip=trip, buyer=owner, status="confirmed")
        rows(old, "Seat").create(
            order=order, trip=trip, person=owner, seat=7, span=(0, 1)
        )
        rows(old, "Event").create(actor=owner, trip=trip, kind="orders")
        for phone in (driver.phone, "71112223346"):
            rows(old, "Invite").create(
                phone=phone, role="dispatch", carrier=company, until=trip.end
            )
        names = (
            "Account",
            "Carrier",
            "Member",
            "Vehicle",
            "Trip",
            "Order",
            "Seat",
            "Invite",
            "Event",
        )
        snapshot = {
            name: list(rows(old, name).order_by("pk").values()) for name in names
        }
    finally:
        current = MigrationExecutor(connection).migrate(latest).apps

    for name, data in snapshot.items():
        if name == "Account":
            for item in data:
                item["epoch"] += 1
        assert list(rows(current, name).order_by("pk").values(*data[0])) == data
    assert rows(current, "Invite").get(phone=driver.phone).recipient_id == driver.pk
    assert rows(current, "Invite").get(phone="71112223346").recipient_id is None
    assert rows(current, "Account").get(admin=True).pk == owner.pk
