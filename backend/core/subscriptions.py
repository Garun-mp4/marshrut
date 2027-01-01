"""Entitlements are evaluated at read time, even between worker ticks."""

from datetime import datetime, timedelta

from django.db import transaction
from django.utils.timezone import localdate, now

from .catalogue import FEATURES, integer, renewal
from .common import check
from .models import Carrier, Event, Invoice, Pattern, Resource, TariffVersion

MONTH = timedelta(days=30)


def moment(value):
    return datetime.fromisoformat(value) if value else None


def state(c, at=None):
    at = at or now()
    data = c.billing
    future = data.get("next")
    if future and moment(future["start"]) <= at:
        return future, future["slots"], moment(future["end"])
    return data, c.slots, c.until


def access(c, at=None):
    at = at or now()
    data, _, end = state(c, at)
    if data.get("kind") == "ready" or (end and end <= at):
        return False
    return True


def features(c, at=None):
    if not access(c, at):
        return []
    return state(c, at)[0].get("plan", {}).get("features", FEATURES)


def need(c, feature):
    check(
        feature in features(c),
        "Функция недоступна на текущем тарифе. Проверьте подписку.",
    )


def window_limit(c, begin, end):
    limit = state(c, begin)[1]
    future = c.billing.get("next")
    if future and begin < moment(future["start"]) < end:
        limit = min(limit, future["slots"])
    return limit


def ensure_capacity(c, slots, start, stop=None):
    reserved = Resource.objects.filter(
        trip__carrier=c,
        key__startswith=f"slot:{c.pk}:",
        trip__slot__gt=slots,
        period__overlap=(start, stop),
    )
    conflicts = list(reserved.values_list("trip_id", flat=True)[:5])
    check(
        not conflicts,
        "Для уменьшения лимита измените расписание или добавьте слоты. Рейсы № "
        + ", ".join(map(str, conflicts)),
    )


def store(c):
    c.billing_revision += 1
    c.save(
        update_fields=[
            "billing",
            "billing_revision",
            "balance",
            "trial",
            "slots",
            "until",
        ]
    )
    if "schedule" not in features(c):
        Pattern.objects.filter(carrier=c, paused=False).update(paused=True)


def snapshot(c):
    data, n, end = state(c)
    return dict(
        name=data.get("plan", {}).get("name", ""),
        slots=n,
        until=end.isoformat() if end else None,
        balance=c.balance,
        discount=c.billing.get("discount", 0),
        discountEnd=c.billing.get("discountEnd", ""),
        kind=data.get("kind", "legacy"),
        version=data.get("plan", {}).get("version"),
        next=c.billing.get("next", {}).get("start"),
    )


def activate(c, period):
    for k in ("discount", "discountEnd"):
        if k in c.billing:
            period[k] = c.billing[k]
    c.billing = period
    c.slots = period["slots"]
    c.until = moment(period["end"])
    store(c)


def sync(c):
    """Call under the carrier lock. Charge nothing on a scheduled transition."""
    at = now()
    pending = c.billing.get("next")
    if pending and moment(pending["start"]) <= at:
        activate(c, pending)
        Event.objects.create(
            carrier=c, kind="subscription/transition", info={"after": snapshot(c)}
        )
    elif c.until and c.until <= at and not c.billing.get("expired"):
        c.billing["expired"] = True
        # Expiry does not invalidate a still-payable invoice for the next period.
        c.save(update_fields=["billing"])
        Pattern.objects.filter(carrier=c, paused=False).update(paused=True)
        Event.objects.create(
            carrier=c, kind="subscription/expired", info={"after": snapshot(c)}
        )
    overdue = Invoice.objects.filter(
        carrier=c, paid=None, cancelled=None, expires__lte=at
    )
    for bill in overdue:
        bill.cancelled = at
        bill.save(update_fields=["cancelled"])
        Event.objects.create(
            carrier=c, kind="subscription/timeout", info={"record": bill.pk}
        )


def tick():
    ids = set(
        Carrier.objects.filter(until__lte=now())
        .exclude(billing__contains={"expired": True})
        .values_list("pk", flat=True)
    )
    ids.update(
        Invoice.objects.filter(
            paid=None, cancelled=None, expires__lte=now()
        ).values_list("carrier_id", flat=True)
    )
    for pk in sorted(ids):
        with transaction.atomic():
            c = (
                Carrier.objects.select_for_update(skip_locked=True)
                .filter(pk=pk)
                .first()
            )
            if c:
                sync(c)


def current_plan(c, doc):
    data = state(c)[0]
    if data.get("kind") == "ready":
        return None
    if data.get("plan"):
        return data["plan"]
    # Demo fixtures can be created after the data migration.
    original = next((p for p in doc["plans"] if p["id"] == "original"), None)
    if original and original["version"] != 1:
        return TariffVersion.objects.get(tariff="original", generation=1).terms
    return original


def discount(c, at):
    end = c.billing.get("discountEnd")
    return (
        0 if end and end < localdate(at).isoformat() else c.billing.get("discount", 0)
    )


def summary(c, cat):
    doc = cat.published
    data, n, end = state(c)
    kind = data.get("kind", "legacy")
    plan = current_plan(c, doc) if kind != "ready" else None
    listed = next((x for x in doc["plans"] if plan and x["id"] == plan["id"]), None)
    future = data.get("next")
    renew_at = max(now(), end) if end and kind in ("paid", "legacy") else now()
    terms = (
        renewal(plan, listed, renew_at)
        if listed and kind in ("paid", "legacy")
        else None
    )
    return dict(
        rate=data.get("rate"),
        renewal=terms,
        renewalDiscount=discount(c, renew_at),
        carrier=c.pk,
        revision=c.billing_revision + int(data is not c.billing),
        generation=cat.generation,
        kind=kind,
        active=access(c),
        plan=plan,
        archive=listed["archive"] if listed else "",
        slots=n,
        until=end,
        balance=c.balance,
        discount=discount(c, now()),
        discountEnd=c.billing.get("discountEnd", ""),
        next=future,
        trial=doc["trial"]
        if not c.trial and kind in ("legacy", "ready") and not c.until
        else None,
    )


def public_plans(cat, sub=None):
    terms = sub and sub["renewal"]
    return [
        terms if terms and terms["id"] == p["id"] else p
        for p in cat.published["plans"]
        if not p["archive"]
    ]


def no_bill(c):
    check(
        not Invoice.objects.filter(carrier=c, paid=None, cancelled=None).exists(),
        "Есть открытый счёт. Сначала подтвердите или отмените его.",
    )


def version(c, d):
    check(
        d.get("revision") == c.billing_revision,
        "Подписка изменилась. Обновите расчёт.",
        "STALE_SUBSCRIPTION",
    )


def start_trial(c, d, cat):
    no_bill(c)
    version(c, d)
    trial = summary(c, cat)["trial"]
    check(
        trial and trial["days"] and d["generation"] == cat.generation,
        "Пробный период уже использован или условия изменились.",
    )
    p = next(x for x in public_plans(cat) if x["id"] == trial["plan"])
    at = now()
    ensure_capacity(c, trial["slots"], at)
    c.trial = at
    activate(
        c,
        dict(
            kind="trial",
            plan=p,
            start=at.isoformat(),
            end=(at + timedelta(days=trial["days"])).isoformat(),
            slots=trial["slots"],
            rate=0,
        ),
    )


def manual(c, d, cat):
    no_bill(c)
    version(c, d)
    at = now()
    op = d["action"]
    if op == "balance":
        amount = d["amount"]
        check(
            integer(amount, -(10**12), 10**12)
            and amount
            and 0 <= c.balance + amount <= 10**14,
            "Проверьте сумму корректировки и доступный остаток",
        )
        c.balance += amount
    elif op == "discount":
        end = d.get("end", "")
        check(
            integer(d["percent"], 0, 100)
            and (not end or datetime.strptime(end, "%Y-%m-%d").date() >= localdate())
        )
        c.billing.update(discount=d["percent"], discountEnd=end)
    else:
        check(
            not c.billing.get("next"),
            "Следующий период уже оплачен. Сначала сверьте условия.",
        )
        if op == "grant":
            check(
                d["generation"] == cat.generation,
                "Витрина изменилась. Откройте карточку заново.",
            )
            p = next((x for x in public_plans(cat) if x["id"] == d["plan"]), None)
            check(
                p
                and integer(d["slots"], max(1, p["included"]), p["limit"])
                and integer(d["days"], 1, 36500)
            )
            end = at + timedelta(days=d["days"])
            check(
                not c.until or end >= c.until,
                "Срок доступа не может быть короче текущего",
            )
            ensure_capacity(c, d["slots"], at)
            activate(
                c,
                dict(
                    kind="grant",
                    plan=p,
                    start=at.isoformat(),
                    end=end.isoformat(),
                    rate=0,
                    slots=d["slots"],
                ),
            )
            return
        if op == "extend":
            check(integer(d["days"], 1, 36500) and c.until, "Сначала назначьте тариф")
            begin = max(c.until, at)
            period = dict(
                kind="grant",
                plan=current_plan(c, cat.published),
                slots=c.slots,
                rate=0,
                start=begin.isoformat(),
                end=(begin + timedelta(days=d["days"])).isoformat(),
            )
            if begin == at:
                activate(c, period)
                return
            c.billing["next"] = period
        else:
            check(op == "slots" and c.billing.get("kind") != "ready")
            p = current_plan(c, cat.published)
            check(integer(d["slots"], 1, p["limit"]), "Проверьте лимит тарифа")
            ensure_capacity(c, d["slots"], at)
            c.slots = d["slots"]
            c.billing["slots"] = c.slots
    store(c)
