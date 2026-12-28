from datetime import timedelta

from django.db import transaction
from django.utils.timezone import now

from .common import local
from .models import Carrier, Case, Job, Order, Seat, Trip


def sms_text(t, o, action):
    stop = t.spec["stops"][o.detail["a"]]
    when = local(stop, t.state.get("delay", 0))
    boarding = f"{stop['city']} {when:%d.%m %H:%M}, {stop['address']}"
    if action == "assign":
        return f"Смена водителя. {t.driver.name}, {boarding}."
    return {
        "confirmed": f"Бронь подтверждена. {boarding}. Оплата при посадке.",
        "cancel": "Статус отмены обновлён. Проверьте раздел «Мои поездки».",
        "point": f"Изменилось место посадки. {boarding}.",
        "delay": f"Задержка {t.state.get('delay', 0)} мин. {boarding}.",
        "vehicle": f"Замена автобуса. {t.spec['bus'].get('name', '')}. Проверьте кресло.",
        "offer": "Перевозчик предложил замену. Подтвердите её в карточке поездки.",
        "expired": "Время проверки истекло. Выберите рейс заново.",
        "extend": "Поездка продлена. Проверьте доплату в карточке.",
        "exit": "Как прошла поездка? Оставьте отзыв в разделе «Мои поездки».",
        "before": f"Скоро отправление. {boarding}.",
        "exitSoon": "До вашей остановки около 15 минут. Не забудьте багаж.",
    }[action]


def enqueue(t, kind, payload):
    deadline = now() + timedelta(minutes=30)
    if kind == "crew":
        deadline = min(deadline, t.start - timedelta(hours=24))
    key = f"{t.id}:{t.rev}:{kind}:{payload.get('seat', '')}:{payload.get('order', '')}"
    # Callers hold the trip lock. Insert its new outbox records together.
    pending = []

    def add(key, defaults):
        pending.append(Job(key=key, **defaults))

    if kind not in ["attendance", "survey", "flags", "quota", "extra", "resume"]:
        add(
            key=key,
            defaults=dict(
                carrier=t.carrier,
                trip=t,
                kind="ticket",
                payload=dict(action=kind, **payload),
                deadline=deadline,
            ),
        )
    if kind in [
        "confirmed",
        "cancel",
        "point",
        "delay",
        "vehicle",
        "assign",
        "offer",
        "expired",
        "extend",
        "exit",
    ]:
        qs = t.order_set.filter(status__in=["confirmed", "cancelled", "expired"])
        if payload.get("order"):
            qs = qs.filter(pk=payload["order"])
        if not payload.get("order"):
            qs = qs.filter(status="confirmed")
        for o in qs.select_related("buyer"):
            recipients = {o.buyer_id} if o.source != "phone" else {0}
            recipients.update(
                s.person_id
                for s in o.seat_set.select_related("person")
                if s.person
                and s.person.prefs.get("sms")
                and (not payload.get("seat") or s.pk == payload["seat"])
            )
            for r in recipients:
                add(
                    key=f"{key}:sms:{o.id}:{r}",
                    defaults=dict(
                        carrier=t.carrier,
                        trip=t,
                        kind="sms",
                        payload=dict(
                            action=kind, order=o.pk, user=r, text=sms_text(t, o, kind)
                        ),
                    ),
                )
    if kind in ("confirmed", "delay", "cancel", "point"):
        bookings = Seat.objects.filter(trip=t, order__status="confirmed", active=True)
        if payload.get("order"):
            bookings = bookings.filter(order=payload["order"])
        for s in bookings.select_related("order__buyer", "person"):
            user = s.person or s.order.buyer
            for action, i, minutes in [
                ("before", s.span.lower, 60),
                ("exitSoon", s.span.upper, 15),
            ]:
                at = local(t.spec["stops"][i], t.state.get("delay", 0)) - timedelta(
                    minutes=minutes
                )
                if user.prefs.get(action, True):
                    key = f"remind:{s.id}:{action}"
                    reminder = (
                        None
                        if kind == "confirmed"
                        else Job.objects.select_for_update().filter(key=key).first()
                    )
                    if reminder and reminder.state != "queued":
                        # Preserve the sent text, receipt and any ambiguous delivery.
                        continue
                    values = dict(
                        carrier=t.carrier,
                        trip=t,
                        kind="sms",
                        due=at,
                        payload=dict(
                            action=action,
                            seat=s.id,
                            user=user.id,
                            order=s.order_id,
                            text=sms_text(t, s.order, action),
                        ),
                    )
                    if reminder:
                        reminder.payload = values["payload"]
                        reminder.due = at
                        reminder.save(update_fields=["payload", "due"])
                    else:
                        add(key, values)
    Job.objects.bulk_create(pending)


def deliver(job, mode):
    if job.receipt:
        return "done"
    if mode == "delay":
        return "waiting"
    if mode == "reject":
        return "failed"
    job.receipt = f"SIM-{job.id}"
    return "waiting" if mode == "lost" else "done"


@transaction.atomic
def work():
    j = (
        Job.objects.select_for_update(skip_locked=True)
        .filter(state__in=["queued", "waiting"], due__lte=now())
        .order_by("due")
        .first()
    )
    if not j:
        return False
    t = j.trip
    obsolete = False
    if j.key.startswith("remind:"):
        seat = (
            Seat.objects.select_related("order__buyer", "person")
            .filter(pk=j.payload["seat"], active=True, order__status="confirmed")
            .first()
        )
        if not seat:
            obsolete = True
        else:
            before = j.payload["action"] == "before"
            at = local(
                t.spec["stops"][seat.span.lower if before else seat.span.upper],
                t.state.get("delay", 0),
            )
            obsolete = (
                at <= now()
                or seat.state.get("board" if before else "exit")
                or not (seat.person or seat.order.buyer).prefs.get(
                    j.payload["action"], True
                )
            )
    if obsolete:
        j.state = "obsolete"
    else:
        j.attempts += 1
        mode = (
            "delay"
            if t and t.state.get("integrationPause")
            else j.carrier.config.get(j.kind, "ok")
        )
        j.state = deliver(j, mode)
        j.payload.setdefault("history", []).append(
            dict(at=now().isoformat(), state=j.state)
        )
        if mode == "duplicate":
            receipt = j.receipt
            deliver(j, mode)
            j.payload["duplicateIgnored"] = receipt == j.receipt
        if j.state == "waiting":
            if j.attempts >= 7 or (
                j.deadline and j.deadline <= now() and j.payload.get("action") != "crew"
            ):
                j.state = "failed"
            else:
                j.due = now() + timedelta(seconds=10 * 2**j.attempts)
        if j.state == "failed" and t:
            Case.objects.create(
                carrier=j.carrier,
                trip=t,
                author=t.driver,
                kind="Сбой доставки",
                detail=dict(job=j.id, reason=j.kind),
            )
            if j.kind == "ticket":
                t = Trip.objects.select_for_update().get(pk=t.pk)
                t.state["reportError"] = True
                t.save()
    j.save()
    return True


def tick():
    from .booking import expire
    from .models import Pattern
    from .schedule import generate

    for pk in (
        Order.objects.filter(expires__lte=now())
        .values_list("trip_id", flat=True)
        .distinct()
    ):
        with transaction.atomic():
            expire(Trip.objects.select_for_update().get(pk=pk))
    for c in Carrier.objects.filter(until__gt=now()):
        for n in [7, 3, 1]:
            if (c.until.date() - now().date()).days == n:
                Job.objects.get_or_create(
                    key=f"renew:{c.pk}:{c.until}:{n}",
                    defaults=dict(
                        carrier=c, kind="sms", payload=dict(action="renew", days=n)
                    ),
                )
    for p in Pattern.objects.filter(paused=False):
        try:
            generate(p)
        except Exception as exc:
            from django.core.exceptions import ObjectDoesNotExist

            from .common import Fault

            if not isinstance(exc, (Fault, ObjectDoesNotExist)):
                raise
            Case.objects.get_or_create(
                carrier=p.carrier,
                kind="Расписание",
                author_id=p.spec["driver"],
                detail=dict(
                    reason=exc.body["error"]
                    if isinstance(exc, Fault)
                    else "Проверьте назначение водителя",
                    pattern=p.pk,
                ),
            )
