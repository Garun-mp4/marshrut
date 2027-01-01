from .booking import capacity, expire, visit_start
from .common import bump, check, issue, member, message, now, require, rows
from .models import Member, Vehicle
from .notices import resolve
from .schedule import resources, seats


def visit(t, u, k, phase, i, d):
    st = t.state
    if k == "ready":
        check(
            phase == "ready" and (t.device or d.get("reason")) and t.rev == d["rev"],
            "Сверьте ведомость перед выездом",
        )
        st["checked"] = True
    elif k == "arrive":
        check(phase in ("ready", "road"))
        city = visit_start(t, i)
        st.setdefault("visited", []).append(city)
        st["phase"] = "arrived"
        st["checked"] = True
        expire(t, city)
    elif k == "close":
        check(phase == "arrived")
        st["phase"] = "closed"
    elif k == "depart":
        check(phase == "closed")
        for s in rows(t):
            if s.order.status != "confirmed":
                continue
            x = s.state
            if x.get("dispute"):
                continue
            if s.span.lower == i:
                check(x.get("board"), f"Сверьте посадку № {s.seat}")
            if s.span.upper == i:
                check(
                    x.get("exit") and (not s.units or x.get("bag")),
                    f"Сверьте выход и багаж № {s.seat}",
                )
        if len(t.spec["stops"]) == i + 1:
            st["phase"] = "done"
        else:
            st["phase"] = "road"
            st["index"] = i + 1
    st.setdefault("visits", []).append(dict(kind=k, index=i, time=now().isoformat()))


def signature(bus, n):
    for i, row in enumerate(bus["rows"]):
        if n in row:
            return i, row.index(n), row, i == len(bus["rows"]) - 1, bus.get("features")


def replacement(t, d):
    st = t.state
    resolve(
        t,
        "Предложение заменено"
        if not d.get("abort")
        else "Замена отменена. Бронь сохранена",
    )
    if d.get("abort"):
        check(st.get("replacement"))
        st["freeze"] = (
            st.pop("replacement")["previousFreeze"]
            or st.get("handover", 0) > st.get("received", 0)
            or min(capacity(t, 0, len(t.spec["stops"]) - 1)) < 0
        )
        message(t, "abort")
        return
    if d.get("apply"):
        project = st["replacement"]
        check(
            not project["short"]
            and all(z["decision"] == "yes" for z in project["offers"]),
            "Нужны решения по всем пассажирам",
        )
        v = Vehicle.objects.get(pk=project["vehicle"], carrier=t.carrier)
        current = {s.pk: s for s in rows(t)}
        check(
            set(current) == {o["id"] for o in project["offers"]},
            "Состав изменился. Пересоберите перенос",
        )
        t.state.pop("limits", None)
        check(
            min(capacity(t, 0, len(t.spec["stops"]) - 1, v.spec)) >= 0,
            "Повторите проверку багажа",
        )
        old_name = t.spec["bus"].get("name", "Автобус")
        t.vehicle = v
        resources(t)
        t.spec["bus"] = v.spec
        t.state.pop("limits", None)
        t.seat_set.update(active=False)
        for z in project["offers"]:
            s = current[z["id"]]
            s.seat = z["new"]
            s.save()
        st.pop("replacement")
        st["freeze"] = True
        st["handover"] = t.rev + 1
        message(
            t,
            "vehicle",
            _old=dict(
                name=old_name, numbers={z["id"]: z["old"] for z in project["offers"]}
            ),
        )
        return
    expire(t, all_holds=True)
    v = Vehicle.objects.get(pk=d["vehicle"], carrier=t.carrier)
    bus = v.spec
    options = []
    used = []
    emergency = st.get("phase") != "ready"
    old = t.spec["bus"]
    people = list(rows(t))

    def exact(s):
        return s.seat in bus["quota"] and signature(old, s.seat) == signature(
            bus, s.seat
        )

    for s in sorted(people, key=lambda s: not exact(s)):
        free = [
            n
            for n in bus["quota"]
            if not any(
                n == num and x.span.lower < s.span.upper and s.span.lower < x.span.upper
                for x, num in used
            )
        ]
        n = s.seat if s.seat in free else next(iter(free), None)
        used.append((s, n))
        layout = signature(bus, n) if n is not None else None
        options.append(
            dict(
                vehicleName=bus["name"],
                row=layout[0] + 1 if layout else None,
                lastRow=layout[3] if layout else None,
                features=bus.get("features", ""),
                manual=s.order.source in ("phone", "block") or emergency,
                id=s.id,
                old=s.seat,
                new=n,
                decision="yes" if exact(s) and not emergency else "pending",
                a=s.span.lower,
                b=s.span.upper,
            )
        )
    limits = st.pop("limits", None)
    short = min(capacity(t, 0, len(t.spec["stops"]) - 1, bus)) < 0
    if limits:
        st["limits"] = limits
    st["replacement"] = dict(
        revision=t.rev + 1,
        previousFreeze=st.get("replacement", {}).get(
            "previousFreeze", st.get("freeze", False)
        ),
        vehicle=v.pk,
        name=bus["name"],
        offers=options,
        short=short or any(not o["new"] for o in options),
        emergency=emergency,
    )
    st["freeze"] = True
    message(t, "offer")


def dispatch(t, u, d, op):
    x = t.state
    old = None
    if op == "decision":
        s = rows(t).get(pk=d["seatId"])
        require(u == s.person or u == s.order.buyer and not s.person)
        check(
            x.get("phase") != "done"
            and not s.state.get("exit")
            and not s.state.get("returning"),
            "Предложение завершено",
        )
        project = x.get("replacement")
        check(
            project
            and d.get("rev", t.rev) >= project.get("revision", t.rev)
            and d.get("rev", t.rev) <= t.rev,
            "Предложение изменилось. Проверьте замену",
            "VERSION_CONFLICT",
        )
        o = next((z for z in project["offers"] if z["id"] == s.id), None)
        check(o and type(d["accept"]) is bool)
        check(o["decision"] == "pending" and o["new"] and d["new"] == o["new"])
        o["decision"] = "yes" if d["accept"] else "no"
    else:
        require(member(u, t.carrier, "owner", "dispatch"))
        check(
            d["rev"] == t.rev,
            "Данные обновились. Проверьте ведомость",
            "VERSION_CONFLICT",
        )
        if op == "replacement":
            replacement(t, d)
        elif op == "manual-decision":
            s = rows(t).get(pk=d["seatId"])
            check(
                d["reason"].strip()
                and (
                    s.order.source in ("phone", "block")
                    or x["replacement"]["emergency"]
                ),
                "Нужно решение пассажира",
            )
            offer = next(o for o in x["replacement"]["offers"] if o["id"] == s.id)
            check(
                type(d["accept"]) is bool
                and offer["decision"] == "pending"
                and offer["new"]
            )
            offer["decision"] = "yes" if d["accept"] else "no"
        elif op == "delay":
            old = x.get("delay", 0)
            check(type(d["minutes"]) is int and 0 <= d["minutes"] <= 1440)
            x["delay"] = d["minutes"]
        elif op == "point":
            stop = t.spec["stops"][d["index"]]
            check(d["address"].strip())
            old = dict(index=d["index"], address=stop["address"])
            stop.update(
                address=d["address"], landmark=d["landmark"], coords=d["coords"]
            )
        elif op == "assign":
            old = dict(id=t.driver_id, name=t.driver.name)
            x.pop("seq", None)
            t.driver = Member.objects.get(
                carrier=t.carrier, user_id=d["driver"], active=True, role="driver"
            ).user
            check(d["reason"].strip())
            issue(t, u, "Передача смены", reason=d["reason"])
            from .shifts import finish

            finish(t, True)
            t.assignment += 1
            t.seen = None
            t.device = ""
            x["freeze"] = True
            x["handover"] = t.rev + 1
            if x.get("replacement"):
                x["replacement"]["previousFreeze"] = True
            expire(t, all_holds=True)
            resources(t)
        elif op == "resume":
            check(
                not x.get("replacement") and d.get("reason"), "Укажите результат сверки"
            )
            check(
                t.seen
                and t.device
                and member(t.driver, t.carrier, "driver")
                and x.get("received", 0) >= x.get("handover", 0),
                "Дождитесь загрузки ведомости водителем",
            )
            check(min(capacity(t, 0, len(t.spec["stops"]) - 1)) >= 0, "Превышена квота")
            x["freeze"] = False
        elif op == "quota":
            check(set(d["quota"]) <= set(seats(t.spec["bus"])))
            t.spec["bus"]["quota"] = d["quota"]
            check(all(0 <= d[k] <= t.spec["bus"][k] for k in ("units", "mass")))
            x["limits"] = {k: d[k] for k in ("units", "mass")}
            if min(capacity(t, 0, len(t.spec["stops"]) - 1)) < 0:
                x["freeze"] = True
                issue(t, u, "Превышение квоты")
        elif op == "extra":
            a, b = d["a"], d["b"]
            check(0 <= a < b < len(t.spec["stops"]))
            size, weight = capacity(t, a, b)
            check(
                0 <= d["units"] <= size and 0 <= d["mass"] <= weight,
                "Недостаточно места",
            )
            x.setdefault("extra", []).append(
                dict(a=a, b=b, units=d["units"], mass=d["mass"])
            )
        elif op == "flags":
            for k in ("pause", "offlineSales", "integrationPause"):
                if k in d:
                    x[k] = bool(d[k])
        elif op == "unblock":
            s = rows(t).get(pk=d["seatId"], order__status="block")
            s.order.seat_set.update(active=False)
            s.order.status = "cancelled"
            s.order.save()
        elif op == "withdraw":
            if d.get("cancelBookings"):
                x["cancel"] = True
                check(
                    x.get("phase") == "ready"
                    and not x.get("replacement")
                    and not rows(t).filter(state__board=True).exists(),
                    "Сначала завершите посадку или замену",
                )
                expire(t, all_holds=True)
                message(t, "withdraw")
                from .checkout import withdraw

                withdraw(t, u)
                for seat in rows(t):
                    seat.active = False
                    seat.state["cancelled"] = True
                    if seat.state.get("ticket"):
                        seat.state["returned"] = True
                    seat.save(update_fields=["active", "state"])
                t.order_set.filter(status__in=["confirmed", "block"]).update(
                    status="cancelled", expires=None
                )
            check(not rows(t).exists(), "На рейсе есть обязательства")
            if not d.get("cancelBookings"):
                from .checkout import withdraw

                withdraw(t, u)
            from .shifts import finish

            finish(t)
            x["cancel"] = True
            t.resource_set.all().delete()
        else:
            require(False)
    if op in ("decision", "manual-decision"):
        resolve(
            t,
            "Замена согласована" if d["accept"] else "Вы отказались. Бронь сохранена",
            s.id,
        )
    if op != "withdraw" or not d.get("cancelBookings"):
        message(t, op, _old=old)
    bump(t)
