from .common import (
    Fault,
    bump,
    check,
    issue,
    line,
    member,
    message,
    now,
    require,
    rows,
    staff,
)


def manifest(t, u, device):
    from .booking import expire

    staff(u, t)
    expire(t)
    from .waitlist import demand, distribute

    if device:
        require(u.id == t.driver_id and member(u, t.carrier, "driver"))
        check(
            not t.device or t.device == device,
            "Ведомость на другом устройстве. Попросите диспетчера передать смену.",
        )
        t.device = device
        t.seen = now()
        t.save(update_fields=["device", "seen"])
    distribute(t)
    from .shifts import methods

    return dict(
        demand=demand(t)
        if not device and member(u, t.carrier, "owner", "dispatch")
        else [],
        paymentVersion=1,
        methods=methods(t),
        company=t.carrier_id,
        id=t.id,
        rev=t.rev,
        assignment=t.assignment,
        driver=t.driver_id,
        device=device,
        stops=t.spec["stops"],
        bus=t.spec["bus"],
        fares=t.spec["fares"],
        state=t.state,
        people=[
            dict(
                **{**line(s), "code": s.code if s.order.code else ""},
                source=s.order.source,
                reason=s.order.detail.get("reason", "")
                if s.order.source == "block"
                else "",
            )
            for s in rows(t)
        ],
        saved=int(now().timestamp() * 1000),
    )


def mark(t, u, d, e):
    staff(u, t)
    if d.get("device"):
        require(
            t.driver_id == u.id
            and t.device == d["device"]
            and t.assignment == d["assignment"]
        )
    else:
        require(member(u, t.carrier, "owner", "dispatch"))
        check(
            d.get("rev") == t.rev,
            "Ведомость обновлена. Сверьте изменения",
            "VERSION_CONFLICT",
        )
    if d.get("device"):
        seq = d["seq"]
        check(
            seq > t.state.get("seq", 0),
            "Действие устарело. Нужна сверка",
            "VERSION_CONFLICT",
        )
        t.state["seq"] = seq
    k = d["kind"]
    e.kind = k
    i = t.state.get("index", 0)
    check(d["index"] == i, "Остановка изменилась. Нужна сверка.", "VERSION_CONFLICT")
    e.info = {
        key: d[key]
        for key in ["seatId", "seq", "index", "at", "reason", "rev", "assignment"]
        if key in d
    }
    phase = t.state.get("phase", "ready")
    check(not t.state.get("cancel") and phase != "done", "Рейс закрыт")
    from .shifts import finish, record, start

    duty = start(t)
    e.info.update(duty=duty.id, shift=duty.shift_id)
    if k in ["arrive", "close", "depart", "ready"]:
        from .operations import visit

        visit(t, u, k, phase, i, d)
    else:
        s = rows(t).get(pk=d["seatId"])
        check(s.order.status == "confirmed", "Сначала проверьте бронь")
        x = s.state
        if x.get("online"):
            check(
                k != "paid" and not (k == "undo" and d.get("field") == "paid"),
                "Билет оплачен онлайн",
            )

        check(not x.get(k) or k in ("undo", "dispute"), "Действие уже выполнено")
        check(phase != "done", "Рейс завершён")
        if k == "board":
            check(
                s.span.lower == i
                and not x.get("board")
                and not x.get("returning")
                and phase in ("arrived", "closed"),
                "Проверьте остановку и посадку",
            )
            check(
                not any(
                    p.span.upper == i
                    and p.seat == s.seat
                    and p.state.get("board")
                    and not p.state.get("exit")
                    for p in rows(t)
                ),
                "Сначала отметьте выход",
            )
            x["actualDriver"] = t.driver_id
        elif k == "exit":
            check(
                s.span.upper == i and x.get("board") and phase in ("arrived", "closed"),
                "Проверьте высадку",
            )
        elif k == "bag":
            check(
                s.span.upper == i
                and s.units
                and x.get("board")
                and phase in ("arrived", "closed"),
                "Проверьте багаж",
            )
        elif k == "absent":
            check(
                phase == "closed" and s.span.lower == i and not x.get("board"),
                "Сначала завершите посадку",
            )
            check(not x.get("returning"), "Сначала завершите возврат билета")
            s.active = False
            if not s.order.seat_set.exclude(pk=s.pk).filter(active=True).exists():
                s.order.status = "absent"
                s.order.save(update_fields=["status"])
            from .models import Seat

            if (
                Seat.objects.filter(person_id=s.person_id, state__absent=True).count()
                >= 1
                and s.person_id
            ):
                issue(t, u, "Проверить неявки", seat=s.seat)
        elif k in ("paid", "ticket"):
            check(
                s.span.lower <= i and not x.get(k) and not x.get("returning"),
                "Проверьте отметку",
            )
        elif k == "undo":
            field = d["field"]
            check(
                d["reason"].strip()
                and field in ["board", "exit", "paid", "bag"]
                and x.get(field)
                and (
                    field == "paid"
                    or (
                        field == "board"
                        and s.span.lower == i
                        and not x.get("exit")
                        and not x.get("extension")
                    )
                    or (field in ("exit", "bag") and s.span.upper == i)
                )
            )
            x.pop(field)
            e.info["field"] = field
        elif k == "dispute":
            issue(t, u, "Сверка", seat=s.seat, seatId=s.pk, reason=d["reason"])
        else:
            raise Fault()
        if k != "undo":
            x[k] = "Т-" + s.code if k == "ticket" else True
        if k in ("absent", "exit"):
            from .notices import resolve

            resolve(t, "Поездка завершена" if k == "exit" else "Отмечена неявка", s.pk)
        record(t, u, s, d, duty)
        if k == "paid":
            e.info.update(method=s.state["method"], amount=s.fare)
        s.save()
        message(t, k, seat=s.pk, order=s.order_id)
    if t.state.get("phase") == "done":
        from .notices import resolve

        resolve(t, "Рейс завершён")
        finish(t)
        from .ledger import settle

        settle(t)
    bump(t)
    return {"rev": t.rev}
