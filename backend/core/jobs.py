from datetime import timedelta

from django.db import transaction
from django.utils.timezone import now

from .common import local
from .models import Carrier, Case, Job, Order, Seat, Trip
from .notices import passenger_text


def sms_text(t, o, action):
    return passenger_text(_sms_text(t, o, action))


def _sms_text(t, o, action):
    stop = t.spec["stops"][o.detail["a"]]
    when = local(stop, t.state.get("delay", 0))
    boarding = f"{stop['city']} {when:%d.%m %H:%M}, {stop['address']}"
    if action == "assign":
        return f"Смена водителя. {t.driver.name}, {boarding}."
    return {
        "confirmed": f"Бронь подтверждена. {boarding}. "
        + ("Оплачено онлайн." if o.detail.get("payment") else "Оплата при посадке."),
        "withdraw": "Рейс отменён. Полный возврат оформляется автоматически."
        if o.detail.get("payment")
        else "Рейс отменён. Выберите другой выезд.",
        "return-ticket": "Возврат билета одобрен.",
        "ticket": "Билет выдан. Проверьте поездку.",
        "cancel": "Статус отмены обновлён. Проверьте раздел «Мои поездки».",
        "point": f"Изменилось место посадки. {boarding}.",
        "delay": f"Задержка {t.state.get('delay', 0)} мин. {boarding}.",
        "vehicle": f"Замена автобуса. {t.spec['bus'].get('name', '')}. Проверьте кресло.",
        "offer": "Перевозчик предложил замену. Подтвердите её в карточке поездки.",
        "expired": "Время проверки истекло. Выберите рейс заново.",
        "extend": "Поездка продлена. Проверьте доплату в карточке.",
        "exit": "Как прошла поездка? Оставьте отзыв в разделе «Мои поездки».",
        "tripReminder": f"Вы по-прежнему планируете поездку? {boarding}. Ответьте в билете.",
        "before": f"Скоро отправление. {boarding}.",
        "exitSoon": "До вашей остановки около 15 минут. Не забудьте багаж.",
    }[action]


def enqueue(t, kind, payload, *, confirmed=None):
    from .notices import publish

    old = payload.pop("_old", None)
    deadline = now() + timedelta(minutes=30)
    if kind == "crew":
        deadline = min(deadline, t.start - timedelta(hours=24))
    key = f"{t.id}:{t.rev}:{kind}:{payload.get('seat', '')}:{payload.get('order', '')}"
    # A confirmation targets one order under the trip lock. Use the same
    # recipient snapshot for the feed, confirmation SMS and reminders.
    if confirmed is None and kind == "confirmed" and payload.get("order"):
        confirmed = list(
            Seat.objects.filter(
                trip=t, order_id=payload["order"], order__status="confirmed"
            ).select_related("order__buyer", "person")
        )
    publish(t, kind, key, payload, old, selected=confirmed)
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
        "withdraw",
        "return-ticket",
        "ticket",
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
        if confirmed is not None:
            orders = [confirmed[0].order] if confirmed else []
        else:
            from django.db.models import Prefetch

            if payload.get("order"):
                qs = t.order_set.filter(
                    pk=payload["order"],
                    status__in=["confirmed", "cancelled", "expired"],
                )
            else:
                qs = t.order_set.filter(status="confirmed")
            orders = qs.select_related("buyer").prefetch_related(
                Prefetch("seat_set", queryset=Seat.objects.select_related("person"))
            )
        for o in orders:
            seats = confirmed if confirmed is not None else o.seat_set.all()
            if (
                kind == "expired"
                and o.detail.get("request")
                and not any(s.identity for s in seats)
            ):
                continue
            if kind == "point" and old["index"] not in (o.detail["a"], o.detail["b"]):
                continue
            recipients = (
                {0}
                if "contact" in o.detail
                else ({o.buyer_id} if o.buyer.prefs.get("sms", True) else set())
            )
            recipients.update(
                s.person_id
                for s in seats
                if s.person
                and (s.active or payload.get("seat"))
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
    if kind in ("confirmed", "delay", "cancel", "point", "transfer"):
        if confirmed is not None:
            bookings = [s for s in confirmed if s.active]
        else:
            bookings = Seat.objects.filter(
                trip=t, order__status="confirmed", active=True
            ).select_related("order__buyer", "person")
            if payload.get("order"):
                bookings = bookings.filter(order=payload["order"])
        reminders = (
            {
                j.key: j
                for j in Job.objects.select_for_update().filter(
                    trip=t, key__startswith="remind:"
                )
            }
            if kind != "confirmed"
            else {}
        )
        rescheduled = []
        for s in bookings:
            if "contact" in s.order.detail:
                continue
            user = s.person or s.order.buyer
            for action, i, minutes in [
                ("tripReminder", s.span.lower, 1440),
                ("before", s.span.lower, 60),
                ("exitSoon", s.span.upper, 15),
            ]:
                if action == "tripReminder" and s.state.get("coming"):
                    continue
                at = local(t.spec["stops"][i], t.state.get("delay", 0)) - timedelta(
                    minutes=minutes
                )
                key = f"remind:{s.id}:{action}"
                reminder = reminders.get(key)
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
                    rescheduled.append(reminder)
                else:
                    add(key, values)
        if rescheduled:
            Job.objects.bulk_update(rescheduled, ["payload", "due"])
    Job.objects.bulk_create(pending, ignore_conflicts=True)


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
            action = j.payload["action"]
            before = action in ("before", "tripReminder")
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
            if action == "tripReminder":
                from .booking import attendance

                obsolete = obsolete or attendance(t, seat) != "ask"
            if not obsolete and not seat.state.get("returning"):
                from .notices import publish

                user = seat.person or seat.order.buyer
                publish(t, j.payload["action"], j.key, {}, selected=[seat])
                obsolete = not user.prefs.get("sms", user.id == seat.order.buyer_id)
            else:
                obsolete = True
    elif j.kind == "sms" and j.payload.get("user"):
        from .models import Account

        user = Account.objects.get(pk=j.payload["user"])
        obsolete = not user.prefs.get("sms", True)
        if (
            j.payload.get("order")
            and not user.prefs.get("sms")
            and not Order.objects.filter(id=j.payload["order"], buyer=user).exists()
        ):
            obsolete = True
        if j.payload.get("request") and j.key.endswith(":offered"):
            from .models import Proposal

            obsolete = (
                obsolete
                or not Proposal.objects.filter(
                    request_id=j.payload["request"], state="open", until__gt=now()
                ).exists()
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
    from .models import Pattern, Request
    from .schedule import generate
    from .waitlist import distribute

    for pk in (
        Order.objects.filter(expires__lte=now())
        .values_list("trip_id", flat=True)
        .distinct()
    ):
        with transaction.atomic():
            trip = Trip.objects.select_for_update().get(pk=pk)
            expire(trip)
            distribute(trip)
    for pk in (
        Request.objects.filter(state__in=["queued", "offered"])
        .values_list("trip_id", flat=True)
        .distinct()
    ):
        with transaction.atomic():
            trip = (
                Trip.objects.select_for_update(skip_locked=True).filter(pk=pk).first()
            )
            if trip:
                expire(trip)
                distribute(trip)
    from .subscriptions import tick as settle_subscriptions

    settle_subscriptions()
    for c in Carrier.objects.filter(until__gt=now()).exclude(billing__has_key="next"):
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
            generate(p, background=True)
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
