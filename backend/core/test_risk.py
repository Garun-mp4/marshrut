from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import IntegrityError, connections, transaction

from .models import Account, Carrier, Order, Seat, Trip, Vehicle, now


@pytest.fixture
def trip():
    c = Carrier.objects.create(name="Пример", state="active")
    return Trip.objects.create(
        carrier=c,
        vehicle=Vehicle.objects.create(carrier=c),
        driver=Account.objects.create(phone="70000000001"),
        day=now().date(),
        start=now(),
        end=now(),
    )


@pytest.mark.django_db(transaction=True)
def test_postgres_exclusion(trip):
    def take(a, b, gate=None):
        if gate:
            gate.wait(timeout=20)
        try:
            with transaction.atomic():
                if gate:
                    Trip.objects.select_for_update().get(pk=trip.pk)
                order = Order.objects.create(
                    trip=trip, buyer_id=trip.driver_id, status="confirmed"
                )
                Seat.objects.create(trip=trip, order=order, seat=7, span=(a, b))
                return True
        except IntegrityError as e:
            assert "no_double_booking" in str(e)
            return False
        finally:
            if gate:
                connections.close_all()

    assert take(1, 2) and take(0, 1) and not take(0, 2)
    Seat.objects.update(active=False)
    gate = Barrier(50)
    with ThreadPoolExecutor(50) as pool:
        assert sum(pool.map(lambda i: take(0, 1 + i % 2, gate), range(50))) == 1
    assert Seat.objects.filter(active=True).count() == 1
