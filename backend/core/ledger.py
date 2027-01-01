"""Rouble kopecks. Journal entries always have an equal and opposite side."""

from datetime import datetime, timedelta

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Sum
from django.utils.timezone import now

from .common import check, local, member
from .models import Carrier, Posting, Seat, Transfer


def controller(user, company):
    # An invited editor is not a beneficiary. Sole drivers get an explicit
    # binding at registration (including pre-existing personal workspaces).
    return member(user, company, "owner") or (
        company.config.get("independent") == user.pk and member(user, company, "driver")
    )


def lock(carrier_id):
    return Carrier.objects.select_for_update(no_key=True).get(pk=carrier_id)


def totals(rows):
    result = {}
    for pair in rows.values("debit", "credit").annotate(total=Sum("amount")):
        for column, sign in (("debit", -1), ("credit", 1)):
            account = pair[column]
            result[account] = result.get(account, 0) + sign * pair["total"]
    return result


def balance(carrier_id):
    amounts = totals(Posting.objects.filter(carrier_id=carrier_id))
    retained = totals(
        Posting.objects.filter(carrier_id=carrier_id, seat__state__claim="review")
    ).get("available", 0)
    return dict(
        disputed=max(0, retained),
        pending=amounts.get("pending", 0),
        reserve=amounts.get("reserve", 0),
        available=max(0, amounts.get("available", 0) - max(0, retained)),
        debt=max(0, -amounts.get("available", 0)),
        outgoing=amounts.get("outgoing", 0),
        paidOut=amounts.get("paidOut", 0),
    )


def post(op, label, src, dest, amount, seat=None):
    if amount:
        Posting.objects.create(
            transfer=op,
            carrier_id=op.carrier_id,
            seat=seat,
            debit=src,
            credit=dest,
            amount=amount,
            reason=label,
            key=f"{op.pk}:{seat.pk if seat else 0}:{src}:{dest}",
        )


def reserve_withdrawal(op):
    check(
        0 < op.amount <= balance(op.carrier_id)["available"],
        "Недостаточно доступных средств",
    )
    post(op, "Заявка на вывод", "available", "outgoing", op.amount)


def capture(op, seats):
    lock(op.carrier_id)
    for seat in seats:
        post(op, "Оплата билета", "provider", "pending", seat.fare, seat)


def reserve_refund(op, seats):
    # Caller holds trip and carrier locks. Move the refundable amount out of
    # spendable funds before sending. A negative available balance is debt.
    for seat in seats:
        value = op.detail["lines"][str(seat.pk)]
        amounts = totals(Posting.objects.filter(seat=seat))
        for src in ("pending", "reserve", "available"):
            n = value if src == "available" else min(value, amounts.get(src, 0))
            post(op, "Средства на возврат", src, "refund", n, seat)
            value -= n


def reserve_used():
    # A finite shared *test* reserve. Debt is scoped to the beneficiary.
    # No other carrier's earnings are available as a source of funds.
    by_company = {}
    for row in (
        Posting.objects.filter(debit="available")
        .values("carrier_id")
        .annotate(n=Sum("amount"))
    ):
        by_company[row["carrier_id"]] = -row["n"]
    for row in (
        Posting.objects.filter(credit="available")
        .values("carrier_id")
        .annotate(n=Sum("amount"))
    ):
        if row["carrier_id"] in by_company:
            by_company[row["carrier_id"]] += row["n"]
    return sum(max(0, -v) for v in by_company.values())


def fund_ready(op):
    with connection.cursor() as c:
        c.execute("SELECT pg_advisory_xact_lock(18291, 921)")
    if balance(op.carrier_id)["debt"] == 0:
        return True
    return reserve_used() <= settings.TEST_RESERVE


def departure(t, s):
    index = s.span.lower
    departures = [x["time"] for x in t.state.get("visits", []) if x["kind"] == "depart"]
    if index < len(departures):
        return datetime.fromisoformat(departures[index])
    return local(t.spec["stops"][index], t.state.get("delay", 0))


def settle(t):
    """Run under the trip lock after terminal stop, refund or reserve deadline."""
    if t.state.get("phase") != "done" or t.state.get("cancel"):
        return
    lock(t.carrier_id)
    for s in Seat.objects.filter(trip=t, state__online=True).select_related("order"):
        if s.state.get("dispute") or s.state.get("claim") in ("review", "processing"):
            continue
        if not any(s.state.get(k) for k in ("board", "absent", "cancelled")):
            continue
        op = Transfer.objects.get(pk=s.order.detail["payment"])
        funds = totals(Posting.objects.filter(seat=s))
        held = (
            s.state.get("absent")
            and now() < departure(t, s) + timedelta(days=3)
            and not s.state.get("refunded")
        )
        dest = "reserve" if held else "available"
        for src in ("pending", "reserve"):
            if src != dest and funds.get(src, 0) > 0:
                label = (
                    "Неявка · резерв"
                    if held
                    else (
                        "Удержание при возврате"
                        if s.state.get("refunded")
                        else "Расчёт рейса"
                    )
                )
                post(op, label, src, dest, funds[src], s)


def maturity():
    # Existing ledger rows are the schedule, not an in-memory timer.
    from django.db.models import Exists, OuterRef

    from .booking_reads import lock_trip

    released = Posting.objects.filter(seat_id=OuterRef("seat_id"), debit="reserve")
    pending = (
        Posting.objects.filter(credit="reserve")
        .exclude(Exists(released))
        .values_list("seat__trip_id", flat=True)
        .distinct()
    )
    for pk in pending:
        with transaction.atomic():
            settle(lock_trip(pk))
