"""Passenger facts are committed with their source, independently of transport."""

import re

from django.core import signing
from django.db import connection
from django.utils.timezone import now

from .common import check, local, require
from .models import Notice, Seat


def passenger_text(text):
    # Stops and display names are free-form fields. Contact details belong
    # in the protected contact flow, never in the feed or simulator.
    return re.sub(r"(?<!\d)\+?\d(?:[ ()-]*\d){9,}(?!\d)", "…", text)


def leg(t, a, b):
    origin, end = (t.spec["stops"][i] for i in (a, b))
    return dict(
        route=passenger_text(f"{origin['city']} → {end['city']}"),
        departure=local(origin, t.state.get("delay", 0)).isoformat(),
        zone=origin["zone"],
        stop=passenger_text(origin["address"]),
        destination=passenger_text(end["address"]),
    )


def describe(t, s, kind, old, offer):
    delay = t.state.get("delay", 0)
    if kind == "delay" and old is None:
        old = 0
    stop = t.spec["stops"][s.span.lower]
    if kind == "delay":
        if old == delay:
            return
        if s.state.get("board"):
            stop = t.spec["stops"][s.span.upper]
        before, after = local(stop, old), local(stop, delay)
        label = "Прибытие" if s.state.get("board") else "Отправление"
        next_day = (
            " Обратите внимание на смену даты." if before.date() != after.date() else ""
        )
        return (
            "Задержка рейса" if delay else "Задержку сняли",
            f"{label} перенесли с {before:%d.%m %H:%M} на {after:%d.%m %H:%M}. Место сохранено."
            + next_day,
        )
    if kind == "point":
        if old["index"] not in (s.span.lower, s.span.upper):
            return
        point = t.spec["stops"][old["index"]]
        return (
            "Изменилась остановка",
            f"{point['city']}, {local(point, delay):%d.%m %H:%M} · {old['address']} → {point['address']}. {point.get('landmark', '')}",
        )
    if kind == "assign":
        if old["id"] == t.driver_id:
            return
        return (
            "Смена водителя",
            f"{old['name']} → {t.driver.name}. Время и место сохранены.",
        )
    if kind == "offer":
        if (
            not offer
            or offer["decision"] != "pending"
            or s.state.get("exit")
            or s.state.get("returning")
        ):
            return
        change = f"№ {s.seat} → № {offer['new']}" if offer["new"] else "Подбираем место"
        return (
            "Замена автобуса",
            f"{t.spec['bus'].get('name', 'Автобус')} → {offer['vehicleName']}. {change}. До замены действует исходная бронь.",
        )
    if kind == "vehicle":
        return (
            "Автобус заменён",
            f"{old['name']} → {t.spec['bus']['name']}. Место № {old['numbers'][s.pk]} → № {s.seat}.",
        )
    if s.state.get("online"):
        if kind == "confirmed":
            return "Бронь подтверждена", "Оплачено онлайн. Покажите билет при посадке."
        if kind == "withdraw":
            return "Рейс отменён", "Полный возврат оформляется автоматически."
        if kind == "cancel":
            if s.state.get("refunded") and s.state.get("claim") == "done":
                return (
                    "Деньги возвращены",
                    f"Возвращено {s.state['refunded'] / 100:.2f} ₽.",
                )
            if s.state.get("claim") == "processing":
                return "Билет отменён", "Возврат в обработке."
            if s.state.get("claim") == "review":
                return "Обращение принято", "Дождитесь решения перевозчика."
            return (
                "Решение по возврату",
                "Откройте заказ и проверьте ответ перевозчика.",
            )
    if kind == "expired" and s.order.detail.get("prepay"):
        return (
            "Оформление завершено",
            "Билет не выдан. Проверьте статус оплаты в заказе.",
        )
    if kind == "cancel" and s.state.get("returning"):
        return (
            "Возврат запрошен",
            "Дождитесь решения перевозчика. По билету пока нельзя сесть.",
        )
    return {
        "confirmed": (
            "Бронь подтверждена",
            "Поездка подтверждена. Оплата при посадке."
            if s.state.get("coming")
            else "Место закреплено за вами. За сутки до посадки напомним о поездке.",
        ),
        "transfer": (
            "Вам передали место",
            "Теперь вы можете ответить на предложение о замене.",
        ),
        "expired": (
            "Ведомость не подтвердила бронь",
            "Место освобождено. Выберите рейс заново.",
        ),
        "cancel": ("Бронь отменена", "Место освобождено."),
        "return-ticket": (
            "Возврат билета одобрен",
            "Билет недействителен. Расчёт с перевозчиком проводится отдельно.",
        ),
        "ticket": ("Билет выдан", "Билет доступен в «Моих поездках»."),
        "withdraw": (
            "Рейс отменён",
            "Выберите другой выезд. По вопросам оплаты обратитесь к перевозчику.",
        ),
        "abort": ("Замену отменили", "Исходная бронь сохранена."),
        "absent": (
            "Отмечена неявка",
            "Место освобождено. Если вы на месте, обратитесь к водителю.",
        ),
        "tripReminder": (
            "Вы по-прежнему планируете поездку?",
            "Откройте билет и выберите «Да, поеду», чтобы водитель знал о ваших планах. Если планы изменились, отмените бронь.",
        ),
        "before": ("Скоро отправление", "Проверьте адрес посадки и приготовьте билет."),
        "exitSoon": (
            "Скоро выход",
            f"Расчётное прибытие в {local(t.spec['stops'][s.span.upper], delay):%H:%M %d.%m}. Не забудьте багаж.",
        ),
    }.get(kind)


def publish(t, kind, source, payload, old=None, selected=None):
    if kind not in {
        "delay",
        "point",
        "assign",
        "vehicle",
        "offer",
        "abort",
        "confirmed",
        "cancel",
        "ticket",
        "return-ticket",
        "withdraw",
        "transfer",
        "absent",
        "tripReminder",
        "before",
        "exitSoon",
        "expired",
    }:
        return
    project = t.state.get("replacement", {})
    offers = {x["id"]: x for x in project.get("offers", [])}
    if selected is None:
        selected = (
            Seat.objects.select_related("order")
            .filter(trip=t)
            .exclude(order__source__in=["phone", "block"])
        )
        if payload.get("seat"):
            selected = selected.filter(pk=payload["seat"])
        elif payload.get("order"):
            selected = selected.filter(order_id=payload["order"])
        else:
            selected = selected.filter(active=True, order__status="confirmed")
    entries = []
    for s in selected:
        if s.order.source in ("block", "phone") or ("contact" in s.order.detail):
            continue
        if not s.order.code and not (kind == "expired" and s.identity):
            continue
        offer = offers.get(s.id)
        text = describe(t, s, kind, old, offer)
        if not text:
            continue
        owner = s.person_id or s.order.buyer_id
        recipients = {owner}
        if kind not in (
            "tripReminder",
            "before",
            "exitSoon",
            "transfer",
        ) and not source.startswith("transfer:"):
            recipients.add(s.order.buyer_id)
        for user in recipients:
            answer = bool(kind == "offer" and offer["new"] and owner == user)
            entries.append(
                Notice(
                    recipient_id=user,
                    trip=t,
                    order_id=s.order_id,
                    seat=s,
                    source=f"{source}:{s.pk}",
                    kind=kind,
                    actionable=answer,
                    snapshot=dict(
                        **leg(t, s.span.lower, s.span.upper),
                        title=text[0],
                        text=passenger_text(text[1]),
                        number=s.seat,
                        revision=project.get("revision") if kind == "offer" else None,
                    ),
                )
            )
    Notice.objects.bulk_create(entries, ignore_conflicts=True)


def resolve(t, reason, seat=None):
    pending = Notice.objects.filter(trip=t, kind="offer", actionable=True)
    if seat:
        pending = pending.filter(seat_id=seat)
    pending.update(actionable=False, resolution=reason)


def feed(u, d):
    rows = Notice.objects.filter(recipient=u)
    unread = rows.filter(read_at=None).count()
    if d.get("badge"):
        return dict(user=u.id, unread=unread)
    if d.get("filter") == "unread":
        rows = rows.filter(read_at=None)
    if d.get("filter") == "reply":
        rows = rows.filter(actionable=True)
    if d.get("before"):
        rows = rows.filter(id__lt=int(d["before"]))
    if d.get("id"):
        rows = rows.filter(id=int(d["id"]))
    with connection.cursor() as c:
        c.execute("SELECT pg_current_snapshot()::text")
        snapshot = signing.dumps([u.pk, c.fetchone()[0]], salt="feed")
    items = list(
        rows.order_by("-id").values(
            "id",
            "at",
            "kind",
            "read_at",
            "order_id",
            "seat_id",
            "actionable",
            "resolution",
            "snapshot",
        )[:26]
    )
    if d.get("id"):
        require(items)
    return dict(
        user=u.id,
        items=items[:25],
        more=len(items) > 25,
        unread=unread,
        snapshot=snapshot,
    )


def mark_read(u, d):
    rows = Notice.objects.filter(recipient=u)
    if "id" in d:
        require(rows.filter(pk=d["id"]).exists())
        rows = rows.filter(pk=d["id"])
    else:
        # A transaction may have reserved a lower sequence id before the dialog
        # and commit after it. Limit updates to rows visible in the original snapshot.
        try:
            recipient, snapshot = signing.loads(d["snapshot"], salt="feed")
        except signing.BadSignature:
            check(False, "Обновите ленту")
        require(recipient == u.pk)
        rows = rows.extra(
            where=["pg_visible_in_snapshot(xmin::text::xid8,%s::pg_snapshot)"],
            params=[snapshot],
        )
    return dict(changed=rows.filter(read_at=None).update(read_at=now()))
