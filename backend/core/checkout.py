"""Ticket checkout. All booking changes run with the trip row locked."""

import re
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.db.models import Q
from django.utils.timezone import now

from . import gateway, ledger
from .booking import (
    allowed,
    bump,
    capacity,
    check,
    confirm,
    cost,
    expire,
    message,
    release,
    require,
)
from .booking_reads import lock_trip
from .common import Fault, member, seal
from .models import BookingLimit, Carrier, Order, Posting, Seat, Transfer


def blocked(t, buyer):
    return (
        Order.objects.filter(
            trip=t, buyer_id=buyer, source="web", status__in=["hold", "waiting"]
        ).exists()
        or BookingLimit.objects.filter(trip=t, buyer_id=buyer, until__gt=now()).exists()
    )


def released(o, status):
    # Expiry from a withdrawn offer, failed device or operator is not abuse.
    if o.detail.get("request") and not o.detail.get("accepted"):
        o.detail["expiry"] = "closed"
        return
    if status == "cancelled":
        o.detail["expiry"] = "cancelled"
    if (
        o.detail.get("expiry") in ("timeout", "cancelled")
        and not o.detail.get("capturing")
        and not o.detail.get("providerFault")
    ):
        row, _ = BookingLimit.objects.get_or_create(trip=o.trip, buyer_id=o.buyer_id)
        row.missed += 1
        if row.missed >= 2:
            row.until = now() + timedelta(minutes=15)
            row.missed = 0
        row.save()
    if o.status == "waiting":
        for op in o.transfer_set.filter(kind="pay", status="waiting"):
            enqueue(op, "cancel")


def accept_order(t, o, op):
    if (
        o.detail.get("capturing")
        or o.detail.get("payment")
        or o.status not in ("hold", "expired")
    ):
        return False
    if o.status == "expired" and o.detail.get("expiry") != "timeout":
        return False
    if o.detail.get("assignment") != t.assignment or t.state.get("cancel"):
        return False
    a, b = o.detail["a"], o.detail["b"]
    try:
        allowed(t, a, awaiting_device=True)
        if cost(t, a, b) != o.detail["price"]:
            return False
    except Fault:
        return False
    parts = list(o.seat_set.all())
    if not parts or sum(s.fare for s in parts) != op.amount:
        return False
    bus = t.spec["bus"]
    if len(parts) > bus.get("limit", 16) or not all(
        s.seat in bus["quota"]
        and s.fare == o.detail["price"] + s.units * bus["bagPrice"]
        for s in parts
    ):
        return False
    if (
        Seat.objects.filter(
            trip=t, active=True, seat__in=[s.seat for s in parts], span__overlap=(a, b)
        )
        .exclude(order=o)
        .exists()
    ):
        return False
    size, mass = capacity(t, a, b)
    if size < sum(s.units for s in parts if not s.active) or mass < sum(
        s.mass for s in parts if not s.active
    ):
        return False
    o.seat_set.update(active=True)
    o.status = "hold"
    o.detail["capturing"] = op.pk
    o.expires = now() + timedelta(seconds=60)
    if t.state.get("checked"):
        t.state.setdefault("waiting", []).append(o.id)
        o.status = "waiting"
        op.status = "waiting"
        op.due = o.expires
        op.save()
    else:
        enqueue(op, "capture")
    o.save()
    bump(t)
    return True


def enqueue(op, step):
    if step == "cancel":
        op.detail["cancelRequested"] = True
    op.step = step
    op.status = "capture" if step == "capture" else "queued"
    op.lease = ""
    op.sent = None
    op.due = now()
    op.save()


def receipt_received(t, o):
    op = o.transfer_set.select_for_update().get(
        pk=o.detail["capturing"], status="waiting"
    )
    t.state["waiting"].remove(o.id)
    o.status = "hold"
    o.expires = now() + timedelta(seconds=60)
    o.detail["received"] = t.assignment
    o.save()
    enqueue(op, "capture")
    bump(t)
    return {"rev": t.rev}


def payment_result(t, o, op, result):
    status = result["status"]
    if status == "waiting_for_capture":
        if o.detail.get("capturing") == op.pk:
            if (
                op.step == "poll"
                and not op.detail.get("cancelRequested")
                and o.status == "hold"
            ):
                enqueue(op, "capture")
            else:
                op.status = "unknown"
            return
        if op.step == "cancel":
            op.status = "unknown"
            return
        if not accept_order(t, o, op):
            if o.status == "hold":
                o.detail["expiry"] = "closed"
                release(o, "expired")
                bump(t)
            enqueue(op, "cancel")
        return
    if status in ("canceled", "rejected"):
        op.status = "failed"
        if o.status in ("hold", "waiting") and o.detail.get("capturing") == op.pk:
            o.detail["expiry"] = "closed"
            release(o, "expired")
            bump(t)
        elif status == "rejected":
            o.detail["providerFault"] = True
            o.save()
        return
    check(status == "succeeded")
    valid = (
        o.status == "hold"
        and o.detail.get("capturing") == op.id
        and not o.detail.get("payment")
        and o.detail["assignment"] == t.assignment
        and not t.state.get("cancel")
        and (not t.state.get("checked") or o.detail.get("received") == t.assignment)
    )
    if valid:
        try:
            allowed(t, o.detail["a"], awaiting_device=True)
            valid = cost(t, o.detail["a"], o.detail["b"]) == o.detail["price"] and all(
                s.active and s.seat in t.spec["bus"]["quota"] for s in o.seat_set.all()
            )
        except Fault:
            valid = False
    if not valid:
        # The original order must never be revived by compensation.
        op.status = "reversed"
        ledger.lock(t.carrier_id)
        ledger.post(op, "Списание без выдачи билета", "provider", "refund", op.amount)
        Transfer.objects.get_or_create(
            kind="refund",
            order=o,
            actor=op.actor,
            carrier_id=t.carrier_id,
            detail__reversal=op.id,
            defaults=dict(
                amount=op.amount,
                mode=op.mode,
                status="queued",
                detail=dict(
                    paymentRef=op.external,
                    reversal=op.pk,
                    lines={},
                    reason="Не удалось выдать билет",
                ),
            ),
        )
        if o.status == "hold" and not o.detail.get("payment"):
            o.detail["expiry"] = "closed"
            release(o, "expired")
            bump(t)
        return
    op.status = "done"
    parts = list(o.seat_set.select_related("order"))
    o.detail["payment"] = op.id
    o.detail.pop("capturing", None)
    o.save(update_fields=["detail"])
    for s in parts:
        s.state.update(online=True, paid=True, method="Онлайн")
        s.order = o
    Seat.objects.bulk_update(parts, ["state"])
    ledger.capture(op, parts)
    confirm(o, parts)
    BookingLimit.objects.filter(trip=t, buyer=o.buyer).delete()
    bump(t)


def quote(t, seat, at):
    when = ledger.departure(t, seat)
    delta = when - at
    if t.state.get("delay", 0) > 60 or t.state.get("cancel"):
        rate = 100
    elif delta <= timedelta(0):
        rate = 75
    else:
        rate = 95 if delta >= timedelta(hours=2) else 85
    return (seat.fare * rate + 50) // 100, delta <= timedelta(0)


def checkout_card(o, owner):
    if not o.detail.get("prepay"):
        return None
    t = o.trip
    data = dict(
        paid=bool(o.detail.get("payment")),
        ready=o.detail.get("ready", False),
        now=now(),
        mode=settings.CHECKOUT,
    )
    if not owner:
        return data
    ops = list(o.transfer_set.order_by("-created"))
    payment = next((v for v in ops if v.kind == "pay"), None)
    data.update(
        attempt=payment.pk if payment else None,
        link=payment.detail.get("link")
        if payment and payment.status == "open"
        else None,
        status=payment.status if payment else "",
        canPay=gateway.ready("pay") and not settings.SALES_PAUSED,
        paused=settings.SALES_PAUSED,
        checks=bool(t.state.get("checked")),
        refunds=[],
        quotes=[],
        price=sum(s.fare for s in o.seat_set.all()),
    )
    if data["paid"]:
        for s in o.seat_set.all():
            if (
                s.state.get("claim")
                or s.state.get("refunded")
                or s.state.get("cancelled")
            ):
                continue
            amount, manual = quote(t, s, data["now"])
            data["quotes"].append(
                dict(
                    id=s.id,
                    seat=s.seat,
                    amount=amount,
                    fare=s.fare,
                    manual=manual or bool(s.state.get("board")),
                )
            )
    for op in ops:
        if op.kind == "refund":
            data["refunds"].append(
                dict(
                    id=op.pk,
                    amount=op.amount,
                    status=op.status,
                    reason=op.detail.get("resolution", ""),
                    numbers=op.detail.get("numbers", []),
                )
            )
    return data


def pay(t, o, u, d):
    check(
        o.status == "hold" and o.detail.get("ready") and not o.detail.get("capturing"),
        "Оформление завершено. Обновите заказ.",
    )
    check(not settings.SALES_PAUSED, "Онлайн-продажи временно приостановлены")
    check(gateway.ready("pay"), "Тестовый магазин не подключён")
    allowed(t, o.detail["a"], awaiting_device=True)
    amount = sum(s.fare for s in o.seat_set.all())
    check(
        amount == d["amount"]
        and cost(t, o.detail["a"], o.detail["b"]) == o.detail["price"],
        "Цена изменилась",
    )
    active = (
        o.transfer_set.filter(kind="pay")
        .exclude(status__in=["failed", "reversed", "done"])
        .first()
    )
    if not active:
        active = Transfer.objects.create(
            kind="pay",
            order=o,
            mode=settings.CHECKOUT,
            actor=u,
            carrier=t.carrier,
            status="queued",
            amount=amount,
            detail=dict(
                decline=bool(d.get("decline") and settings.CHECKOUT == "local")
            ),
        )
    return dict(id=active.id)


def start_refund(t, o, parts, lines, actor, reason, review=False):
    ledger.lock(t.carrier_id)
    paid = o.transfer_set.get(pk=o.detail["payment"], status="done")
    op = Transfer.objects.create(
        kind="refund",
        order=o,
        actor=actor,
        carrier=t.carrier,
        mode=paid.mode,
        amount=sum(lines.values()),
        status="review" if review else "queued",
        detail=dict(
            paymentRef=paid.external,
            lines=lines,
            numbers=[s.seat for s in parts],
            reason=reason,
        ),
    )
    if not review:
        approve(t, o, op, parts)
    else:
        for s in parts:
            s.state["claim"] = "review"
            s.save(update_fields=["state"])
    return op


def approve(t, o, op, parts):
    ledger.lock(t.carrier_id)
    for s in parts:
        s.state.update(claim="processing", cancelled=True)
        s.active = False
        s.save()
    if not o.seat_set.filter(active=True).exists():
        o.status = "cancelled"
        o.save()
    ledger.reserve_refund(op, parts)
    enqueue(op, "create")


def refund(t, o, u, d):
    require(o.detail.get("payment"))
    ids = d["seats"]
    check(isinstance(ids, list) and ids and len(ids) == len(set(ids)))
    parts = list(o.seat_set.filter(pk__in=ids))
    check(
        len(parts) == len(ids)
        and all(
            not any(s.state.get(k) for k in ("claim", "cancelled", "refunded"))
            for s in parts
        ),
        "Возврат уже оформлен",
    )
    at = now()
    lines = {str(s.pk): quote(t, s, at)[0] for s in parts}
    manual = any(quote(t, s, at)[1] or s.state.get("board") for s in parts)
    if d.get("exception") is True:
        manual = True
        lines = {str(s.pk): s.fare for s in parts}
    check(
        sum(lines.values()) == d["amount"] and manual == d["manual"],
        "Условия возврата изменились. Обновите заказ.",
    )
    reason = str(d.get("reason", "")).strip()[:400]
    check(not manual or reason, "Укажите причину обращения")
    op = start_refund(t, o, parts, lines, u, reason or "Отказ от поездки", manual)
    if manual:
        op.detail["hours"] = (at - ledger.departure(t, parts[0])).total_seconds() / 3600
        op.detail["exception"] = d.get("exception") is True
        op.detail["requestedAt"] = at.isoformat()
        op.save()
    for s in parts:
        message(t, "cancel", order=o.id, seat=s.id)
    bump(t)
    return {"id": op.id}


def withdraw(t, u):
    for o in t.order_set.filter(source="web", detail__has_key="payment"):
        # Previously refunded fares can still have a retained fraction. Include
        # only the outstanding amount, even if an earlier transfer is in flight.
        o.transfer_set.filter(status="review").update(status="superseded")
        remaining = {}
        parts = []
        for seat in o.seat_set.all():
            retained = ledger.totals(Posting.objects.filter(seat=seat)).get(
                "pending", 0
            )
            if retained > 0:
                remaining[str(seat.pk)] = retained
                parts.append(seat)
        if parts:
            start_refund(t, o, parts, remaining, u, "Отмена рейса")
    t.state["waiting"] = []


def review(t, op, u, d):
    require(
        member(u, t.carrier, "owner", "dispatch") or ledger.controller(u, t.carrier)
    )
    check(op.status == "review", "Заявка уже рассмотрена")
    text = d["reason"].strip()[:400]
    if d["action"] == "approve":
        check(not op.detail.get("exception"), "Укажите решение по полному возврату")
        hours = op.detail["hours"]
        check(
            hours <= 72,
            "Прошло более трёх суток. Для исключения укажите основание полного возврата.",
        )
        if hours > 3:
            check(
                d.get("basis") in ("illness", "accident"),
                "Проверьте основание для обращения после трёх часов",
            )
            op.detail["basis"] = d["basis"]
    check(text and d["action"] in ("deny", "approve", "full"))
    op.detail.update(resolution=text, reviewer=u.pk, resolved=now().isoformat())
    parts = list(op.order.seat_set.filter(pk__in=op.detail["lines"].keys()))
    if d["action"] == "deny":
        op.status = "denied"
        for s in parts:
            s.state.pop("claim", None)
            s.save()
    else:
        if d["action"] == "full":
            op.detail["lines"] = {str(s.pk): s.fare for s in parts}
            op.amount = sum(op.detail["lines"].values())
        approve(t, op.order, op, parts)
    op.save()
    ledger.settle(t)
    for s in parts:
        message(t, "cancel", order=op.order_id, seat=s.id)
    bump(t)
    return {"id": op.pk}


def handle(u, path, d, e):
    if path == "finance/payouts":
        company = ledger.lock(int(d["carrier"]))
        require(ledger.controller(u, company))
        check(
            not settings.PAYOUTS_PAUSED and gateway.ready("payout"),
            "Вывод временно недоступен",
        )
        check(
            u.pin_hash and check_password(d["pin"], u.pin_hash),
            "Проверьте рабочий PIN или задайте его в настройках",
        )
        token = d["token"]
        check(isinstance(token, str))
        if token.startswith("saved:"):
            from .common import read

            saved = Transfer.objects.get(
                pk=token[6:],
                carrier=company,
                actor=u,
                kind="payout",
                mode=settings.CHECKOUT,
                status="done",
            )
            check(saved.detail["last4"] == d["last4"])
            token = read(saved.detail["token"])["id"]
        check(
            settings.CHECKOUT != "local"
            or (token == "test-card" and d["last4"] == "4477"),
            "Используйте учебную карту",
        )
        check(
            isinstance(token, str)
            and 1 <= len(token) <= 256
            and not token.isdigit()
            and re.fullmatch(r"[0-9]{4}", d["last4"])
        )
        check(type(d["amount"]) is int and d["amount"] > 0)
        e.carrier = company
        op = Transfer.objects.create(
            carrier=company,
            actor=u,
            kind="payout",
            mode=settings.CHECKOUT,
            status="queued",
            amount=d["amount"],
            detail=dict(token=seal({"id": token}), last4=d["last4"]),
        )
        ledger.reserve_withdrawal(op)
        return {"id": op.pk}
    if path == "finance/recheck":
        require(u.admin)
        op = Transfer.objects.select_for_update().get(pk=d["id"])
        if op.kind == "refund" and op.status == "unfunded":
            check(ledger.fund_ready(op), "Недостаточно средств тестового резерва")
            enqueue(op, "create")
        elif op.kind == "refund" and op.status == "failed":
            # A definitive rejection has no side effect at the provider.
            # Retain the original held funds and failed reference in the audit trail.
            child = Transfer.objects.create(
                kind="refund",
                actor=u,
                order=op.order,
                carrier_id=op.carrier_id,
                amount=op.amount,
                mode=op.mode,
                status="queued",
                detail={**op.detail, "retryOf": op.pk},
            )
            op.status = "superseded"
            op.save()
            return {"id": child.pk}
        else:
            check(
                op.status == "unknown" and op.external,
                "Нужна сверка с реестром провайдера",
            )
            enqueue(op, "poll")
        return {"id": op.pk}
    if path == "finance/review":
        t = lock_trip(Transfer.objects.get(pk=d["id"], kind="refund").order.trip_id)
        op = Transfer.objects.select_for_update().get(pk=d["id"])
        e.trip = t
        e.carrier = t.carrier
        return review(t, op, u, d)
    t = lock_trip(Order.objects.get(pk=path.split("/")[1]).trip_id)
    expire(t)
    o = Order.objects.get(pk=path.split("/")[1], buyer=u, trip=t)
    require(o.detail.get("prepay"))
    e.trip = t
    e.carrier = t.carrier
    if path.endswith("/payments"):
        return pay(t, o, u, d)
    return refund(t, o, u, d)


def finance(u, d):
    company = Carrier.objects.get(pk=d["carrier"]) if d.get("carrier") else None
    owner = bool(company and ledger.controller(u, company))
    manager = bool(company and member(u, company, "dispatch", "owner"))
    require(owner or manager or u.admin)
    ops = Transfer.objects.select_related("order")
    rows = Posting.objects.all()
    if company:
        ops = ops.filter(carrier=company)
        rows = rows.filter(carrier=company)
    if not (u.admin or owner):
        ops = ops.filter(kind="refund")
    if d.get("search"):
        ops = ops.filter(
            Q(id__icontains=d["search"]) | Q(external__icontains=d["search"])
        )
        rows = rows.filter(transfer__in=ops)
    items = []
    from django.db.models import Case, Value, When

    ops = ops.annotate(
        priority=Case(
            When(status__in=["unknown", "unfunded", "review"], then=Value(0)),
            When(kind="refund", status="failed", then=Value(0)),
            default=Value(1),
        )
    )
    for op in ops.order_by("priority", "-updated")[:200]:
        items.append(
            dict(
                id=op.id,
                amount=op.amount,
                kind=op.kind,
                status=op.status,
                carrier=op.carrier_id,
                trip=op.order.trip_id if op.order_id else None,
                at=op.created,
                reason=op.detail.get("reason"),
                hours=op.detail.get("hours"),
                exception=op.detail.get("exception", False),
                last4=op.detail.get("last4"),
                numbers=op.detail.get("numbers"),
                resolution=op.detail.get("resolution"),
                canCheck=bool(
                    u.admin
                    and (
                        (op.status == "unknown" and op.external)
                        or (op.kind == "refund" and op.status in ("unfunded", "failed"))
                    )
                ),
            )
        )
    saved = (
        Transfer.objects.filter(
            actor=u,
            carrier=company,
            mode=settings.CHECKOUT,
            kind="payout",
            status="done",
        )
        .order_by("-created")
        .first()
        if owner
        else None
    )
    return dict(
        reserve=settings.TEST_RESERVE - ledger.reserve_used() if u.admin else None,
        hasPin=bool(u.pin_hash),
        name=company.name if company else "Все перевозчики",
        saved=dict(token="saved:" + saved.id, last4=saved.detail["last4"])
        if saved
        else None,
        owner=owner,
        review=owner or manager,
        mode=settings.CHECKOUT,
        agent=settings.YOO_AGENT_ID if owner and gateway.ready("payout") else "",
        canPay=owner and gateway.ready("payout") and not settings.PAYOUTS_PAUSED,
        balance=ledger.balance(company.pk) if owner else None,
        items=items,
        journal=list(
            rows.order_by("-id").values(
                "at",
                "carrier_id",
                "transfer_id",
                "seat_id",
                "reason",
                "amount",
                "debit",
                "credit",
            )[:200]
        )
        if owner or u.admin
        else [],
    )
