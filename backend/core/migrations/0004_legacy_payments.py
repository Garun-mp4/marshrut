"""Keep old seat flags and distinguish unknown cashflow from cash."""

from django.db import migrations
from django.db.models import Q


def load_legacy(apps, schema_editor):
    Shift, Duty, Charge, Movement, Seat, Event = [
        apps.get_model("core", name)
        for name in ("Shift", "Duty", "Charge", "Movement", "Seat", "Event")
    ]
    events = {
        (e.trip_id, e.info.get("seatId")): e
        for e in Event.objects.filter(kind="paid").order_by("id")
    }
    for seat in (
        Seat.objects.filter(Q(state__paid=True) | Q(state__board=True))
        .select_related("trip__carrier")
        .iterator()
    ):
        t = seat.trip
        payment = events.get((t.id, seat.pk))
        # Import for reconciliation under the current assignment. Do not infer
        # an actor, receipt time or payment method from a boarding mark.
        shift, _ = Shift.objects.get_or_create(
            driver_id=t.driver_id, carrier_id=t.carrier_id
        )
        value = t.spec["bus"].get("payments") or t.carrier.config.get("payments")
        methods = (
            [value]
            if value and value != "Наличные или карта"
            else ["Наличные", "Карта"]
        )
        duty, _ = Duty.objects.get_or_create(
            shift=shift,
            trip=t,
            assignment=t.assignment,
            defaults=dict(
                methods=methods,
                ended=shift.started if t.state.get("phase") == "done" else None,
                handover=t.assignment > 1,
            ),
        )
        paid = seat.state.get("paid")
        charge = Charge.objects.create(
            duty=duty,
            seat=seat,
            fare=seat.fare,
            method="Не указан" if paid else "",
            balance=seat.fare if paid else 0,
        )
        if paid:
            Movement.objects.create(
                charge=charge,
                kind="paid",
                method="Не указан",
                amount=seat.fare,
                at=payment.at if payment else None,
                author_id=payment.actor_id if payment else None,
                source="Перенос отметки",
            )


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0003_duty_charge_movement_request_proposal_shift_and_more")
    ]
    operations = [migrations.RunPython(load_legacy, migrations.RunPython.noop)]
