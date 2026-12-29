import secrets
from datetime import timedelta

from django.utils.timezone import now

from .common import bump, check, local, message, phone, require, rows, seal, staff
from .models import Event, Invite, Order, Seat
from .schedule import live, seats


def release(o, status):
    o.status = status
    o.expires = None
    o.save()
    o.seat_set.update(active=False)
    t = o.trip
    if o.pk in t.state.get("waiting", []):
        t.state["waiting"].remove(o.pk)


def expire(t, city=None, all_holds=False):
    candidates = t.order_set.filter(status__in=["hold", "waiting", "block"])
    if city is None and not all_holds:
        candidates = candidates.filter(expires__lte=now())
    for o in candidates:
        if o.expires <= now() or (
            o.status != "block"
            and (
                all_holds or city is not None and visit_start(t, o.detail["a"]) == city
            )
        ):
            o.trip = t
            from .waitlist import end_hold

            end_hold(
                o,
                "ended",
                "Рейс отменён. Выберите другой выезд."
                if t.state.get("cancel")
                else "Время истекло. Запишитесь заново."
                if o.expires <= now()
                else "Изменились условия рейса. Проверьте выезд заново.",
            )
            release(o, "expired")
            Event.objects.create(kind="expired", trip=t, carrier=t.carrier)
            message(t, "expired", order=o.id)
            bump(t)


def visit_start(t, i):
    stops = t.spec["stops"]
    while i and stops[i - 1]["city"] == stops[i]["city"]:
        i -= 1
    return i


def allowed(t, a, web=True, extension=False):
    x = t.state
    check(
        live(t.carrier)
        and not any(
            x.get(k)
            for k in ["freeze", "cancel", "pause", "replacement", "reportError"]
        )
        and x.get("phase") != "done",
        "Продажи приостановлены",
        "SALES_STOP",
    )
    i = x.get("index", 0)
    check(
        a >= i and (a > i or extension or x.get("phase") != "closed"),
        "Посадка завершена",
        "CITY_ARRIVED",
    )
    if web:
        cutoff = t.spec["bus"].get("cutoff", 0)
        if cutoff:
            check(
                local(t.spec["stops"][a], x.get("delay", 0))
                > now() + timedelta(minutes=cutoff),
                "Онлайн-бронирование закрыто",
            )
        check(
            visit_start(t, a) not in x.get("visited", []),
            "Автобус уже в городе",
            "CITY_ARRIVED",
        )
        check(
            local(t.spec["stops"][visit_start(t, a)], x.get("delay", 0)) > now(),
            "Уточняем время прибытия",
            "STALE",
        )
    if x.get("checked") and web:
        check(
            t.seen
            and t.seen > now() - timedelta(seconds=20)
            and not x.get("offlineSales"),
            "Нет связи с водителем",
            "DRIVER_OFFLINE",
        )


def capacity(t, a, b, bus=None, loads=None):
    bus = bus or t.spec["bus"]
    if loads is None:
        loads = list(
            t.seat_set.filter(active=True).only("trip_id", "span", "units", "mass")
        )

    def left(i, k):
        return (
            t.state.get("limits", {}).get(k, bus[k])
            - sum(getattr(s, k) for s in loads if s.span.lower <= i < s.span.upper)
            - sum(s[k] for s in t.state.get("extra", []) if s["a"] <= i < s["b"])
        )

    return [min(left(i, k) for i in range(a, b)) for k in ["units", "mass"]]


def cost(t, a, b):
    price = t.spec["fares"].get(f"{a}-{b}")
    check(price, "Участок закрыт")
    return price


def reserve(t, u, d, source):
    web = source == "web"
    if not web:
        staff(u, t)
        if d.get("device"):
            require(
                t.device == d["device"]
                and t.assignment == d["assignment"]
                and t.driver == u
            )
    a, b = d["a"], d["b"]
    price = cost(t, a, b)
    allowed(t, a, web)
    check(
        d.get("price", price) == price,
        "Цена изменилась. Проверьте сумму",
        "PRICE_CHANGED",
    )

    bus = t.spec["bus"]
    selected = d["items"]
    check(1 <= len(selected) <= 16)
    if web:
        check(len(selected) <= bus.get("limit", 16), "Превышено число мест на заказ")
    available = set(bus["quota"] if web else seats(bus))
    # Reverse managers need trip_id to bind each row without a deferred lookup.
    loads = list(
        t.seat_set.filter(active=True).only("trip_id", "span", "units", "mass", "seat")
    )
    for s in loads:
        if s.span.lower < b and s.span.upper > a:
            available.discard(s.seat)
    check(
        all(i["seat"] in available for i in selected),
        "Кресло уже занято. Выберите другое",
        "SEAT_TAKEN",
    )
    if web:
        check(
            Order.objects.filter(
                buyer=u, status__in=["hold", "waiting"], expires__gt=now()
            ).count()
            < 3,
            "Завершите предыдущее оформление",
        )
    units, mass = capacity(t, a, b, loads=loads)
    calc = []
    for item in selected:
        n = item["seat"]
        check(type(n) is int)
        check(n in available, "Кресло уже занято. Выберите другое", "SEAT_TAKEN")
        available.remove(n)
        bags = item.get("bags", 0)
        large = item.get("large", 0)
        check(all(type(z) is int and 0 <= z <= 4 for z in (bags, large)))
        size = bags + 2 * large
        weight = bags * 10000 + large * 20000
        units -= size
        mass -= weight
        check(
            min(units, mass) >= 0,
            "Недостаточно места для багажа. Измените набор или уточните у диспетчера",
            "BAG_LIMIT",
        )
        calc.append(
            dict(
                seat=n,
                units=size,
                mass=weight,
                fare=price + size * bus["bagPrice"],
                state=dict(bags=bags, large=large, hand=bool(item.get("hand"))),
            )
        )
    if "total" in d:
        check(
            d["total"] == sum(x["fare"] for x in calc),
            "Сумма изменилась. Проверьте стоимость",
            "PRICE_CHANGED",
        )
    status = {"web": "hold", "phone": "confirmed", "block": "block"}[source]
    detail = dict(a=a, b=b, price=price, assignment=t.assignment)
    if d.get("linked"):
        require(Order.objects.filter(id=d["linked"], buyer=u).exists())
        detail["linked"] = d["linked"]
    if source == "block":
        check(d["reason"].strip() and 1 <= d["minutes"] <= 1440)
        detail["reason"] = d["reason"]
    if source == "phone":
        detail["contact"] = seal(dict(name=d["name"], phone=phone(d["phone"])))
    o = Order.objects.create(
        trip=t,
        buyer=u,
        status=status,
        source=source,
        expires=None
        if source == "phone"
        else now() + timedelta(minutes=d["minutes"] if source == "block" else 5),
        detail=detail,
    )
    parts = Seat.objects.bulk_create(
        [
            Seat(
                order=o, trip=t, span=(a, b), code=secrets.token_hex(3).upper(), **item
            )
            for item in calc
        ]
    )
    if source == "phone":
        confirm(o)
    bump(t)
    return outcome(o, parts)


def outcome(o, parts=None):
    if parts is None:
        parts = list(o.seat_set.order_by("pk"))
    return dict(
        first=parts[0].pk,
        id=o.pk,
        status=o.status,
        code=o.code,
        expires=o.expires.isoformat() if o.expires else None,
        total=sum(s.fare for s in parts),
    )


def confirm(o):
    o.code = secrets.token_hex(3).upper()
    o.status = "confirmed"
    o.expires = None
    o.save()
    message(o.trip, "confirmed", order=o.pk)


def identity(d):
    fields = ["name", "birth", "type", "number", "gender", "country"]
    check(
        all(str(d.get(k, "")).strip() for k in fields) and len(d["name"].split()) >= 2,
        "Заполните данные пассажира",
    )
    from datetime import date

    check(date(1900, 1, 1) <= date.fromisoformat(d["birth"]) <= date.today())
    return {k: d[k] for k in fields}


def finalize(t, u, d, receipt):
    o = t.order_set.get(pk=d["order"])
    o.trip = t
    if receipt:
        staff(u, t)
        require(
            t.driver == u
            and t.device
            and t.device == d["device"]
            and t.assignment == d["assignment"] == o.detail["assignment"]
        )
        if o.status == "confirmed":
            return {"rev": t.rev}
        check(
            o.status == "waiting" and d["rev"] == t.rev,
            "Обновите ведомость",
            "VERSION_CONFLICT",
        )
    else:
        require(o.buyer_id == u.pk)
        check(o.status == "hold", "Удержание завершено")
    check(o.expires > now(), "Время истекло")
    a, b = o.detail["a"], o.detail["b"]
    allowed(t, a)
    parts = list(o.seat_set.order_by("pk"))
    check(
        all(s.seat in t.spec["bus"]["quota"] for s in parts),
        "Квота изменилась. Выберите другое место",
    )
    check(cost(t, a, b) == o.detail["price"], "Цена изменилась", "PRICE_CHANGED")
    if not receipt:
        if o.detail.get("request"):
            from .models import Proposal
            from .waitlist import end_hold

            proposal = Proposal.objects.get(
                order=o, state="open", until__gt=now(), request__user=u
            )
            check(
                proposal.detail["total"] == d.get("total") and d.get("rev") == t.rev,
                "Рейс изменился. Проверьте предложение заново",
                "VERSION_CONFLICT",
            )
            end_hold(
                o, "accepted", "Оформление подтверждено. Проверьте статус в поездках."
            )
        people = d["people"]
        check(len(people) == len(parts))
        mine = False
        for s in parts:
            item = next((x for x in people if x["seat"] == s.seat), None)
            check(item)
            if item.get("token"):
                grant = Invite.objects.select_for_update().get(
                    pk=item["token"],
                    role="companion",
                    used__isnull=False,
                    until__gt=now(),
                    detail__owner=u.pk,
                )
                s.person = grant.used
                s.identity = grant.detail["identity"]
                grant.until = now()
                grant.save()
            else:
                if item.get("self"):
                    check(not mine, "Выберите одно своё кресло")
                    mine = True
                    s.person = u
                else:
                    check(item.get("consent"), "Подтвердите полномочия")
                s.identity = seal(identity(item))
                if item.get("save") and s.person == u:
                    u.profile = s.identity
                    u.save(update_fields=["profile"])
            s.save()
    if t.state.get("checked") and not receipt:
        o.status = "waiting"
        o.expires = min(o.expires, now() + timedelta(seconds=60))
        o.detail["assignment"] = t.assignment
        t.state.setdefault("waiting", []).append(o.id)
        o.save()
    else:
        if receipt:
            t.state["waiting"].remove(o.id)
        confirm(o)
    bump(t)
    return {"rev": t.rev} if receipt else outcome(o, parts)


def change(t, u, d, op):
    s = Seat.objects.select_related("order").get(trip=t, pk=d["seatId"], active=True)
    o = s.order
    o.trip = t
    if op in ("extend", "return-ticket") or (op == "cancel" and o.source == "phone"):
        staff(u, t)
    else:
        require(u in [s.person, o.buyer])
    if op == "cancel" and d.get("holdOnly"):
        # A late Back action must not cancel an order already submitted.
        check(o.status == "hold", "Удержание уже завершено")
    if op == "cancel" and o.status in ("hold", "waiting"):
        check(
            not o.detail.get("request") or o.status == "waiting",
            "Откажитесь от предложения в листе ожидания",
        )
        release(o, "cancelled")
    else:
        check(
            o.status == "confirmed" and not t.state.get("replacement"),
            "Обратитесь к диспетчеру",
        )
        if op in ("cancel", "return-ticket"):
            cutoff = t.spec["bus"].get("cancelMinutes", 0)
            if cutoff and op == "cancel" and o.source == "web":
                check(
                    local(t.spec["stops"][s.span.lower], t.state.get("delay", 0))
                    > now() + timedelta(minutes=cutoff),
                    "Время самостоятельной отмены истекло. Свяжитесь с диспетчером",
                )
            check(
                not s.state.get("board") and d["reason"].strip(),
                "Уточните отмену у диспетчера",
            )
            if s.state.get("ticket") and op == "cancel":
                s.state["returning"] = True
            else:
                if op == "return-ticket":
                    check(s.state.pop("returning", False))
                s.active = False
                s.state["cancelled"] = True
                if not o.seat_set.exclude(pk=s.pk).filter(active=True).exists():
                    o.status = "cancelled"
                    o.save()
        elif op == "extend":
            a, b = s.span.upper, d["b"]
            check(
                not t.state.get("freeze") and not t.state.get("replacement"),
                "Дождитесь переноса",
            )
            check(
                s.state.get("board")
                and not s.state.get("exit")
                and t.state["index"] <= a
            )
            check(
                not Order.objects.filter(
                    pk=s.state.get("extension"), status="confirmed"
                ).exists(),
                "Продление уже оформлено",
            )
            allowed(t, a, web=False, extension=True)
            price = cost(t, a, b)
            check(d["consent"] and d["price"] == price, "Подтвердите доплату")
            n = d["seat"]
            check(
                n in seats(t.spec["bus"])
                and not rows(t).filter(span__overlap=(a, b), seat=n).exists(),
                "Кресло уже занято",
                "SEAT_TAKEN",
            )
            size, mass = capacity(t, a, b)
            check(
                size >= s.units and mass >= s.mass,
                "Недостаточно места для багажа",
                "BAG_LIMIT",
            )
            extra = Order.objects.create(
                trip=t,
                buyer=o.buyer,
                source="extension",
                status="confirmed",
                code=secrets.token_hex(3).upper(),
                detail=dict(
                    a=a,
                    b=b,
                    linked=o.pk,
                    price=price,
                    **(
                        {"contact": o.detail["contact"]}
                        if "contact" in o.detail
                        else {}
                    ),
                ),
            )
            s.state["extension"] = extra.id
            Seat.objects.create(
                trip=t,
                order=extra,
                person=s.person,
                identity=s.identity,
                seat=n,
                span=(a, b),
                units=s.units,
                mass=s.mass,
                fare=price,
                code=secrets.token_hex(3).upper(),
                state={k: s.state[k] for k in ("bags", "large", "hand")},
            )
            message(t, "confirmed", order=extra.id)
        elif op == "attendance":
            s.state["coming"] = True
        elif op == "survey":
            require(s.person == u and s.state.get("board"))
            check(d["value"] in ("same", "agreed", "forced"))
            s.state["survey"] = d["value"]
        s.save()
    message(t, op, order=o.pk, seat=s.pk)
    bump(t)
