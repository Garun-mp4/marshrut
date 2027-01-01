"""A trip lock precedes a shift lock. A closed report never changes."""

from collections import defaultdict

from django.db.models import Prefetch
from django.utils.timezone import now

from .common import check, digest, member, require
from .models import Case, Charge, Duty, Movement, Shift, Trip


def methods(t):
    value = t.spec["bus"].get("payments") or t.carrier.config.get("payments")
    if not value or value == "Наличные или карта":
        return ["Наличные", "Карта"]
    return [value]


def start(t):
    duty = (
        Duty.objects.select_related("shift")
        .filter(trip=t, assignment=t.assignment)
        .first()
    )
    if duty:
        require(duty.shift.driver_id == t.driver_id and not duty.ended)
        return duty
    shift, _ = Shift.objects.select_for_update().get_or_create(
        driver=t.driver, carrier=t.carrier, closed=None
    )
    return Duty.objects.create(
        shift=shift, trip=t, assignment=t.assignment, methods=methods(t)
    )


def finish(t, handover=False):
    Duty.objects.filter(trip=t, ended=None).update(ended=now(), handover=handover)


def movement(c, u, kind, method, amount, reason, source, **detail):
    Movement.objects.create(
        charge=c,
        author=u,
        kind=kind,
        method=method,
        amount=amount,
        reason=reason,
        source=source,
        detail=detail,
    )
    c.balance += amount
    c.method = method
    c.version += 1
    c.save()


def record(t, u, s, d, duty):
    if s.state.get("online"):
        return
    kind = d["kind"]
    if kind not in ("board", "absent", "paid", "dispute", "undo"):
        return
    if kind == "undo" and d["field"] != "paid":
        return
    c, _ = Charge.objects.select_related("duty__shift").get_or_create(
        seat=s, defaults=dict(duty=duty, fare=s.fare)
    )
    if kind not in ("paid", "undo"):
        return
    source = "Ведомость" if d.get("device") else "Диспетчерская"
    if kind == "paid":
        check(not c.balance and not s.state.get("refunded"), "Сверьте историю платежей")
        if c.duty_id != duty.id:
            check(not c.movement_set.exists(), "Нужна корректировка прежней смены")
            c.duty = duty
        method = d.get("method", "Не указан")
        check(
            "method" not in d or method in methods(t),
            "Способ оплаты изменился. Сверьте ведомость",
        )
        check(d.get("amount", c.fare) == c.fare, "Сумма изменилась. Обновите ведомость")
        movement(
            c, u, "paid", method, c.fare, "", source, seq=d.get("seq"), at=d.get("at")
        )
        s.state["method"] = method
    else:
        check(
            c.duty_id == duty.pk
            and c.balance == c.fare
            and not s.state.get("refunded"),
            "Исправьте платёж в исходной смене",
        )
        movement(c, u, "void", c.method, -c.balance, d["reason"], source)
        s.state.pop("method", None)


def line(c):
    s = c.seat
    t = c.duty.trip
    moves = [
        dict(
            id=m.pk,
            at=m.at.isoformat() if m.at else None,
            kind=m.kind,
            method=m.method,
            amount=m.amount,
            author=m.author_id,
            source=m.source,
            reason=m.reason,
            detail=m.detail,
        )
        for m in c.movement_set.all()
    ]
    removed = not s.active or s.state.get("returning")
    due = 0 if removed or not s.state.get("board") else c.fare
    disputed = bool(s.state.get("dispute"))
    return dict(
        id=c.id,
        version=c.version,
        seat=s.seat,
        seatId=s.id,
        trip=t.id,
        order=s.order_id,
        source=s.order.source,
        bags=s.units,
        route=" → ".join(
            t.spec["stops"][i]["city"] for i in (s.span.lower, s.span.upper)
        ),
        a=s.span.lower,
        b=s.span.upper,
        method=c.method,
        fare=c.fare,
        balance=c.balance,
        charged=due,
        unpaid=max(due - c.balance - s.state.get("refunded", 0), 0),
        pending=c.balance if removed else 0,
        dispute=c.fare if disputed else 0,
        state="Неявка"
        if s.state.get("absent")
        else "Возврат"
        if removed
        else "Сел"
        if due
        else "Без посадки",
        moves=moves,
    )


def totals(lines, methods):
    money = {m: dict(received=0, returned=0, net=0) for m in methods}
    sums = dict(charged=0, unpaid=0, pending=0, dispute=0)
    for item in lines:
        for k in sums:
            sums[k] += item[k]
        for move in item["moves"]:
            v = money.setdefault(move["method"], dict(received=0, returned=0, net=0))
            n = move["amount"]
            if move["kind"] == "refund":
                v["returned"] -= n
            else:
                v["received"] += n
            v["net"] += n
    return dict(**sums, money=money, net=sum(x["net"] for x in money.values()))


def calculate(shifts):
    duties = list(
        Duty.objects.filter(shift__in=shifts).select_related("trip").order_by("pk")
    )
    charges = (
        Charge.objects.filter(duty__in=duties)
        .select_related("seat__order")
        .prefetch_related(
            Prefetch("movement_set", queryset=Movement.objects.order_by("id"))
        )
        .order_by("pk")
    )
    parts = defaultdict(list)
    by_id = {x.pk: x for x in duties}
    for c in charges:
        c.duty = by_id[c.duty_id]
        parts[c.duty_id].append(line(c))
    conflicts = defaultdict(list)
    for case in Case.objects.filter(
        trip__in=[x.trip_id for x in duties],
        closed=False,
        kind__in=["Спорная отметка", "Передача смены", "Сверка"],
    ):
        conflicts[case.trip_id].append(case.pk)
    groups = defaultdict(list)
    responsible = {s.pk: s.driver_id for s in shifts}
    for duty in duties:
        t = duty.trip
        lines = parts[duty.pk]
        groups[duty.shift_id].append(
            dict(
                id=t.id,
                assignment=duty.assignment,
                date=str(t.day),
                driver=responsible[duty.shift_id],
                route=" → ".join(x["city"] for x in t.spec["stops"]),
                ended=bool(duty.ended),
                handover=duty.handover,
                device=digest(t.device) if t.device else "",
                rev=t.rev,
                conflicts=sorted(conflicts[t.pk]),
                methods=duty.methods,
                lines=lines,
                **totals(lines, duty.methods),
            )
        )
    results = []
    for shift in shifts:
        trips = groups[shift.pk]
        all_lines = [line for trip in trips for line in trip["lines"]]
        current = dict(
            trips=trips,
            **totals(
                all_lines, dict.fromkeys(m for trip in trips for m in trip["methods"])
            ),
        )
        version = digest([current, shift.status, shift.report])
        results.append(
            dict(
                id=shift.id,
                status=shift.status,
                started=shift.started.isoformat(),
                closed=shift.closed.isoformat() if shift.closed else None,
                by=shift.closed_by_id,
                driver=shift.driver.name,
                driverId=shift.driver_id,
                carrier=shift.carrier_id,
                report=shift.report,
                current=current,
                version=version,
            )
        )
    return results


def listing(u, d):
    carrier = int(d["carrier"])
    driver = d.get("mine") == "1"
    require(
        member(u, carrier, "driver")
        if driver
        else member(u, carrier, "owner", "dispatch")
    )
    qs = Shift.objects.filter(carrier=carrier).select_related("driver").order_by("-id")
    if driver:
        qs = qs.filter(driver=u)
    if d.get("id"):
        qs = qs.filter(pk=d["id"])
    results = calculate(list(qs))
    for result in results:
        for t in result["current"]["trips"]:
            t["sameDevice"] = bool(
                t["device"] and t["device"] == digest(d.get("device"))
            )
    return dict(user=u.id, items=results)


def reconcile(u, d, e):
    ids = Duty.objects.filter(shift_id=d["id"]).values_list("trip_id", flat=True)
    locked = {
        t.id: t
        for t in Trip.objects.select_for_update().filter(id__in=ids).order_by("id")
    }
    shift = (
        Shift.objects.select_for_update(of=("self",))
        .select_related("driver")
        .get(pk=d["id"])
    )
    e.carrier = shift.carrier
    manager = member(u, shift.carrier, "owner", "dispatch")
    driver = shift.driver_id == u.id and member(u, shift.carrier, "driver")
    require(manager or driver)
    summary = calculate([shift])[0]
    current = summary["current"]
    action = d["action"]
    check(
        summary["version"] == d["version"],
        "Смена изменилась. Сверьте обновлённые суммы и подтвердите ещё раз",
        "VERSION_CONFLICT",
    )
    reason = d.get("reason", "").strip()
    check(
        isinstance(reason, str) and len(reason) <= 2000,
        "Сократите пояснение до 2 000 символов",
    )
    if action in ("refund", "void", "correct", "collect"):
        require(manager or (driver and shift.status == "open"))
        c = Charge.objects.select_related("duty", "seat").get(
            pk=d["charge"], duty__shift=shift
        )
        s = c.seat
        t = locked[s.trip_id]
        check(reason, "Укажите причину")
        check(
            d.get("chargeVersion", c.version) == c.version,
            "Операция изменилась. Проверьте сумму.",
            "VERSION_CONFLICT",
        )
        check(
            manager
            or (
                not c.duty.handover
                and t.driver_id == u.id
                and d.get("device") == t.device
                and t.device
            ),
            "Исправление доступно диспетчеру или на устройстве водителя",
        )
        e.trip = t
        e.info.update(charge=c.pk, seatId=s.id, action=action)
        detail = dict(late=bool(shift.closed), report=digest(shift.report))
        source = "Корректировка" if shift.closed else "Сверка"
        if action == "refund":
            amount = d["amount"]
            check(
                type(amount) is int and 0 < amount <= c.balance,
                "Проверьте сумму возврата",
            )
            movement(c, u, action, c.method, -amount, reason, source, **detail)
            s.state["refunded"] = s.state.get("refunded", 0) + amount
        else:
            check(not s.state.get("refunded"), "По месту уже проведён возврат")
            if action != "collect":
                check(c.balance == c.fare, "Платёж уже отменён")
                movement(c, u, "void", c.method, -c.balance, reason, source, **detail)
                s.state.pop("paid", None)
                s.state.pop("method", None)
            if action != "void":
                check(
                    not c.balance
                    and d["method"] in c.duty.methods
                    and s.active
                    and not s.state.get("returning"),
                    "Проверьте способ и место",
                )
                movement(c, u, "paid", d["method"], c.fare, reason, source, **detail)
                s.state.update(paid=True, method=c.method)
        s.save(update_fields=["state"])
        from .common import bump

        bump(t)
        return {"id": shift.id}
    require(action in ("close", "submit", "approve"))
    check(not shift.closed, "Смена уже закрыта")
    trips = current["trips"]
    check(
        trips and all(t["ended"] for t in trips),
        "Сначала завершите или передайте все рейсы",
    )
    if action == "approve":
        require(manager)
        check(reason, "Запишите результат проверки")
    else:
        require(driver and shift.status == "open")
        if action == "close":
            check(
                d.get("synced") is True
                and d.get("device")
                and all(
                    not t["handover"]
                    and not t["conflicts"]
                    and t["device"] == digest(d["device"])
                    for t in trips
                ),
                "Нужно сверить устройства и спорные отметки с диспетчером",
            )
    facts = d["facts"]
    check(isinstance(facts, dict), "Укажите фактические суммы")
    check(
        facts.keys() == current["money"].keys()
        and all(type(x) is int and abs(x) < 10**12 for x in facts.values()),
        "Укажите фактический итог по каждому способу",
    )
    delta = {k: v - current["money"][k]["net"] for k, v in facts.items()}
    if action == "close":
        check(
            not any(delta.values())
            and not any(current[k] for k in ("pending", "unpaid", "dispute")),
            "Передайте расхождение диспетчеру",
        )
    if action == "submit":
        check(reason, "Укажите, что нужно сверить")
    shift.report = dict(
        current=current,
        delta=delta,
        facts=facts,
        reason=reason,
        by=u.id,
        at=now().isoformat(),
        previous=shift.report,
    )
    shift.status = "review" if action == "submit" else "closed"
    if action != "submit":
        shift.closed = now()
        shift.closed_by = u
    shift.save()
    return {"id": shift.id}
