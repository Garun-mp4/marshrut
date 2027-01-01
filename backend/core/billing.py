"""One server-side quote for administrators and company owners."""

from datetime import timedelta

from django.core import signing
from django.db import transaction
from django.utils.timezone import localtime, now

from .catalogue import catalogue, integer, renewal
from .common import check, digest, member, require
from .models import Carrier, Invoice
from .subscriptions import (
    MONTH,
    activate,
    current_plan,
    discount,
    ensure_capacity,
    manual,
    moment,
    no_bill,
    snapshot,
    start_trial,
    store,
    sync,
    version,
)


def prorate(amount, seconds):
    return (amount * seconds + 1296000) // 2592000


def calculate(c, d, cat, *, quoted_at=None):
    version(c, d)
    check(d["generation"] == cat.generation, "Условия изменились. Проверьте витрину.")
    at = now()
    doc = cat.published
    current = current_plan(c, doc)
    active = c.until and c.until > at
    data = c.billing
    check(not (data.get("next") and not active), "Обновите подписку перед расчётом")
    paid = active and data.get("kind") not in ("trial", "grant")
    listed = next((x for x in doc["plans"] if x["id"] == d["plan"]), None)
    check(listed, "Тариф недоступен")
    same = current and current["id"] == listed["id"]
    requested = d["slots"]
    check(integer(requested, 1, 100))
    increase = paid and same and requested > c.slots and d.get("intent") != "renew"
    upgrade = (
        paid
        and not same
        and listed["level"] > current["level"]
        and listed["limit"] >= c.slots
    )
    immediate = bool(increase or upgrade)
    check(not data.get("next") or immediate, "Следующий период уже оформлен.")
    check(
        not listed["archive"]
        or (
            same
            and (increase or listed["archive"] == "renew")
            and data.get("kind") not in ("trial", "ready")
        ),
        "Продление тарифа закрыто. Выберите другой тариф.",
    )
    later = active and not immediate and (paid or d.get("when") != "now")
    start = c.until if later else at
    p = listed
    if same and data.get("kind") in ("paid", "legacy", None):
        p = current if increase else renewal(current, listed, start)
    slots = max(requested, p["included"], c.slots if upgrade else 1)
    check(
        slots <= p["limit"],
        f"Максимум слотов на тарифе — {p['limit']}. Выберите другой тариф.",
    )
    end = c.until if immediate else start + MONTH
    ensure_capacity(c, slots, start, end if data.get("next") else None)
    gross = p["base"] + max(0, slots - p["included"]) * p["extra"]
    pct = discount(c, start)
    rate = (gross * (100 - pct) + 50) // 100
    delta = rate
    seconds = 0
    if immediate:
        if data.get("rate") is None or data.get("unverified"):
            check(
                increase,
                "Нет точных данных о прежней оплате. Нужна сверка с администратором.",
            )
            previous = p["base"] + max(0, c.slots - p["included"]) * p["extra"]
            old = (previous * (100 - pct) + 50) // 100
        else:
            old = data["rate"]
        seconds = max(1, round((end - (quoted_at or at)).total_seconds()))
        delta = prorate(abs(rate - old), seconds) * (1 if rate >= old else -1)
    credit = max(0, -delta)
    reserve = min(max(0, delta), c.balance)
    due = max(0, delta) - reserve
    result = dict(
        plan=p,
        slots=slots,
        rate=rate,
        gross=gross,
        percent=pct,
        credit=credit,
        reserve=reserve,
        due=due,
        seconds=seconds,
        revision=c.billing_revision,
        generation=cat.generation,
        carrier=c.pk,
        action="change" if immediate else "period",
        start=start.isoformat() if later else "",
        end=end.isoformat() if later or immediate else "",
        baseEnd=c.until.isoformat() if c.until else "",
        balance=c.balance,
        lost=[k for k in current["features"] if k not in p["features"]]
        if active and current
        else [],
    )
    return result


@transaction.atomic
def quote(u, d):
    c = Carrier.objects.select_for_update().get(pk=d["carrier"])
    require(u.admin or member(u, c, "owner"))
    check(c.state == "active", "Компания не активна")
    sync(c)
    at = now()
    q = calculate(c, d, catalogue(), quoted_at=at)
    q["token"] = signing.dumps([at.isoformat(), digest(q)], salt="subscription-quote")
    return q


def issue(c, d, cat, e):
    no_bill(c)
    try:
        timestamp, expected = signing.loads(
            d["token"], salt="subscription-quote", max_age=600
        )
    except signing.BadSignature:
        check(False, "Расчёт устарел. Получите новый расчёт.")
    quoted_at = moment(timestamp)
    q = calculate(c, d, cat, quoted_at=quoted_at)
    check(
        localtime(quoted_at).date() == localtime().date() and digest(q) == expected,
        "Условия или сумма изменились. Получите новый расчёт.",
    )
    at = now()
    expires = at + timedelta(days=7)
    if q["action"] == "change":
        expires = min(
            c.until,
            localtime(at).replace(hour=0, minute=0, second=0, microsecond=0)
            + timedelta(days=1),
        )
    bill = Invoice.objects.create(
        carrier=c, slots=q["slots"], price=q["due"], detail=q, expires=expires
    )
    e.info.update(
        record=bill.pk,
        amount=q["due"],
        tariff=q["plan"]["name"],
        version=q["plan"]["version"],
    )
    if not bill.price:
        pay(c, bill)
    return {"invoice": bill.pk, "paid": not bill.price}


def pay(c, bill):
    at = now()
    q = bill.detail
    check(q, "Старый счёт без условий тарифа. Сверьте его вручную.")
    check(bill.expires > at, "Срок счёта истёк. Нужна сверка.")
    version(c, q)
    check(c.balance >= q["reserve"], "Баланс изменился. Нужна сверка.")
    start = max(at, moment(q["start"]) or at)
    adjustment = q["action"] == "change"
    end = moment(q["end"]) if adjustment else start + MONTH
    check(end > at, "Период закончился. Нужна сверка.")
    check(not c.billing.get("next") or adjustment, "Следующий период уже оформлен")
    ensure_capacity(c, bill.slots, start, end if c.billing.get("next") else None)
    c.balance += q["credit"] - q["reserve"]
    period = dict(
        plan=q["plan"],
        kind="paid",
        start=start.isoformat(),
        end=end.isoformat(),
        slots=bill.slots,
        rate=q["rate"],
        invoice=bill.pk,
        unverified=adjustment
        and (c.billing.get("rate") is None or bool(c.billing.get("unverified"))),
    )
    if adjustment and c.billing.get("next"):
        period["next"] = c.billing["next"]
    if start > at:
        c.billing["next"] = period
        store(c)
    else:
        activate(c, period)
    bill.paid = at
    bill.detail.update(appliedStart=period["start"], appliedEnd=period["end"])
    bill.save(update_fields=["paid", "detail"])


def reconcile(c, bill, d, e):
    """Credit a verified transfer without guessing the missing or expired terms."""
    check(
        not bill.paid and (bill.cancelled or not bill.detail), "Проверьте статус счёта"
    )
    reason = d.get("reason", "").strip()
    check(
        0 < len(reason) <= 500 and d["amount"] == bill.price and bill.price > 0,
        "Сверьте сумму и укажите основание",
    )
    check(
        not Invoice.objects.filter(
            carrier=c, paid=None, cancelled=None, expires__isnull=False
        ).exists(),
        "Сначала завершите расчёт по открытому счёту",
    )
    check(c.balance + bill.price <= 10**14)
    c.balance += bill.price
    store(c)
    bill.paid = now()
    bill.detail["reconciled"] = True
    bill.save(update_fields=["paid", "detail"])
    e.info.update(reason=reason, action="reconcile", record=bill.pk, amount=bill.price)


def handle(path, u, d, e):
    admin = path.startswith("admin/")
    if admin:
        require(u.admin)
    action = path.split("/")[-1]
    if action in ("pay", "void"):
        carrier = Invoice.objects.values_list("carrier_id", flat=True).get(pk=d["id"])
    else:
        carrier = d["carrier"]
    c = Carrier.objects.select_for_update().get(pk=carrier)
    require(admin or member(u, c, "owner"))
    e.carrier = c
    sync(c)
    before = snapshot(c)
    e.info = {"before": before}
    if admin and action not in ("pay", "void"):
        reason = d.get("reason", "").strip()
        check(0 < len(reason) <= 500, "Укажите причину изменения")
        e.info.update(reason=reason, action=d.get("action", action))
    result = {}
    if action in ("pay", "void"):
        bill = Invoice.objects.select_for_update().get(pk=d["id"], carrier=c)
        if action == "pay" and d.get("reconcile") is True:
            require(admin)
            reconcile(c, bill, d, e)
            e.info["after"] = snapshot(c)
            return result
        check(
            not bill.paid and not bill.cancelled,
            "Счёт уже закрыт. Проверьте состояние платежа.",
        )
        e.info.update(record=bill.pk, amount=bill.price)
        if action == "pay":
            require(admin)
            check(c.state == "active", "Компания не активна")
            pay(c, bill)
        else:
            require(admin or bill.detail)
            bill.cancelled = now()
            bill.save(update_fields=["cancelled"])
    else:
        cat = catalogue(True)
        check(
            c.state == "active" and not c.config.get("independent"),
            "Проверьте статус компании",
        )
        if action == "trial":
            start_trial(c, d, cat)
        elif action == "adjust":
            require(admin)
            manual(c, d, cat)
        else:
            check(action == "invoice")
            result = issue(c, d, cat, e)
    e.info["after"] = snapshot(c)
    return result
