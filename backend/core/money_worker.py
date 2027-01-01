"""Claim in a short transaction, make the call outside locks, reconcile once."""

import logging
from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.db import transaction
from django.utils.timezone import now

from . import gateway, ledger
from .booking import expire
from .booking_reads import lock_trip
from .checkout import payment_result
from .common import bump, message
from .models import Case, Order, Transfer, uid

log = logging.getLogger(__name__)


def alert(op):
    Case.objects.get_or_create(
        carrier_id=op.carrier_id,
        kind="Сверка платежа",
        detail__operation=op.pk,
        closed=False,
        defaults=dict(
            author_id=op.actor_id, detail=dict(operation=op.pk, status=op.status)
        ),
    )


@transaction.atomic
def claim():
    qs = Transfer.objects.filter(
        status__in=["queued", "capture", "open"], due__lte=now(), mode=settings.CHECKOUT
    )
    if settings.PAYOUTS_PAUSED:
        qs = qs.exclude(kind="payout", sent__isnull=True, step="create")
    op = qs.select_for_update(skip_locked=True).order_by("due", "created").first()
    if not op:
        return None
    if op.sent and now() - op.sent >= timedelta(hours=23, minutes=55):
        op.status = "unknown"
        op.lease = ""
        op.save()
        alert(op)
        return None
    if op.kind == "refund" and not op.sent and not ledger.fund_ready(op):
        op.status = "unfunded"
        op.save()
        alert(op)
        return None
    if (
        op.kind == "payout"
        and not op.sent
        and not ledger.controller(op.actor, op.carrier)
    ):
        ledger.lock(op.carrier_id)
        ledger.post(op, "Доступ отозван", "outgoing", "available", op.amount)
        op.status = "failed"
        op.save()
        return None
    op.sent = op.sent or now()
    op.due = now() + timedelta(seconds=45)
    op.lease = uid()
    op.save()
    return op


@transaction.atomic
def apply(attempt, result):
    t = lock_trip(attempt.order.trip_id) if attempt.order_id else None
    op = Transfer.objects.select_for_update().get(pk=attempt.pk)
    if op.lease != attempt.lease or op.status != attempt.status:
        return
    op.lease = ""
    op.external = result["id"]
    status = result["status"]
    if status == "pending":
        link = result.get("confirmation", {}).get("confirmation_url")
        if link:
            parsed = urlparse(link)
            if parsed.scheme != "https" or parsed.hostname not in (
                "yoomoney.ru",
                "yookassa.ru",
                "checkout.yookassa.ru",
            ):
                raise gateway.Uncertain()
            op.detail["link"] = link
        op.step = "poll"
        op.status = "open"
        op.due = now() + timedelta(
            seconds=5 if now() - op.created < timedelta(minutes=12) else 60
        )
    elif op.kind == "pay":
        expire(t)
        order = Order.objects.get(pk=op.order_id)
        order.trip = t
        op.detail.pop("link", None)
        payment_result(t, order, op, result)
    else:
        ledger.lock(op.carrier_id)
        if status not in ("succeeded", "rejected", "canceled"):
            raise gateway.Uncertain()
        op.status = "done" if status == "succeeded" else "failed"
        if op.kind == "payout":
            ok = op.status == "done"
            ledger.post(
                op,
                "Выплата" if ok else "Выплата отклонена",
                "outgoing",
                "paidOut" if ok else "available",
                op.amount,
            )
        else:
            if op.detail.get("reversal") and status == "succeeded":
                ledger.post(
                    op, "Возврат без выдачи билета", "refund", "provider", op.amount
                )
            for s in op.order.seat_set.filter(pk__in=op.detail["lines"].keys()):
                if status == "succeeded":
                    value = op.detail["lines"][str(s.pk)]
                    ledger.post(
                        op, "Возврат покупателю", "refund", "provider", value, s
                    )
                    total = s.state.get("refunded", 0) + value
                    if total > s.fare:
                        raise gateway.Uncertain()
                    pending = ledger.totals(ledger.Posting.objects.filter(seat=s)).get(
                        "refund", 0
                    )
                    s.state.update(
                        claim="processing" if pending else "done",
                        refunded=total,
                        returned=True,
                    )
                else:
                    s.state["claim"] = "processing"
                s.save(update_fields=["state"])
            ledger.settle(t)
            for sid in op.detail["lines"]:
                message(t, "cancel", order=op.order_id, seat=int(sid))
            bump(t)
    if op.status == "unknown" or (op.status == "failed" and op.kind == "refund"):
        alert(op)
    op.save()


def release_timeouts():
    # Keep the 60-second manifest deadline independent of the slower reminder tick.
    from .waitlist import distribute

    for pk in (
        Order.objects.filter(status__in=["hold", "waiting"], expires__lte=now())
        .values_list("trip_id", flat=True)
        .distinct()[:50]
    ):
        with transaction.atomic():
            t = lock_trip(pk)
            expire(t)
            distribute(t)


def work():
    attempt = claim()
    if not attempt:
        return False
    try:
        result = gateway.send(attempt)
        apply(attempt, result)
    except Exception as exc:
        # A timeout can mean the server succeeded. Preserve the same step, key
        # and payload; never release money on an ambiguous response.
        log.warning("Сверка %s: %s", attempt.pk, type(exc).__name__)
        delay = min(300, 10 + int((now() - attempt.sent).total_seconds() // 3))
        Transfer.objects.filter(pk=attempt.pk, lease=attempt.lease).update(
            lease="", due=now() + timedelta(seconds=delay)
        )
    return True
