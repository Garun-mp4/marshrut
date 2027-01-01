from datetime import UTC, timedelta

from django.db.models import Case as Priority
from django.db.models import Count, Prefetch, Q, When
from django.utils.timezone import localdate, now

from .booking import allowed, attendance, capacity, outcome
from .common import Fault, digest, line, local, member, require
from .models import (
    Carrier,
    Case,
    Directory,
    Event,
    Invite,
    Invoice,
    Job,
    Member,
    Order,
    Review,
    Seat,
    Trip,
)
from .schedule import live, seats


def ratings(c):
    rs = [
        dict(
            id=r.pk,
            score=r.score,
            text=r.detail["text"],
            reply=r.detail.get("reply") if r.detail.get("replyVisible") else "",
            ratings=r.detail["ratings"],
        )
        for r in Review.objects.filter(
            seat__trip__carrier=c, visible=True, seat__trip__demo=False
        )
    ]
    boarded = Seat.objects.filter(trip__carrier=c, trip__demo=False, state__board=True)
    answers = boarded.filter(state__has_key="survey")
    return dict(
        reviews=rs,
        boarded=boarded.count(),
        answers=answers.count(),
        same=answers.filter(state__survey="same").count(),
        denied=Case.objects.filter(
            carrier=c,
            trip__demo=False,
            kind="Отказ в посадке",
            closed=True,
            detail__confirmed=True,
        ).count(),
    )


def overview(t):
    return dict(
        id=t.pk,
        day=t.day,
        driver=t.driver.name,
        driverId=t.driver_id,
        vehicleId=t.vehicle_id,
        carrier=t.carrier.name,
        company=t.carrier_id,
        rev=t.rev,
        phase=t.state.get("phase"),
        delay=t.state.get("delay", 0),
        updated=t.state.get("updated"),
        payment=t.spec["bus"].get("payments")
        or t.carrier.config.get("payments", "Наличные или карта"),
        contact=t.carrier.config.get("contact", "Учебный диспетчер"),
        demo=t.demo,
        **t.spec,
    )


def availability(t, a, b):
    bus = t.spec["bus"]
    taken = {n: "offline" for n in seats(bus) if n not in bus["quota"]}
    for s in t.seat_set.all():
        if (
            s.active
            and s.span.lower < b
            and a < s.span.upper
            and (not s.order.expires or s.order.expires > now())
        ):
            taken[s.seat] = "hold" if s.order.status in ["hold", "waiting"] else "taken"
    free = len(seats(bus)) - len(taken)
    return taken, free


def search(d, pk):
    result = []
    unavailable = []
    after = int(d.get("after", 0))
    nearest = set()
    # Public cards need the driver's name only, never credentials or contacts.
    qs = Trip.objects.select_related("driver", "carrier").only(
        "day",
        "start",
        "end",
        "spec",
        "state",
        "rev",
        "seen",
        "demo",
        "vehicle_id",
        "driver__name",
        "carrier__name",
        "carrier__config",
        "carrier__state",
        "carrier__until",
        "carrier__billing",
    )
    if not pk:
        # Reject unrelated routes before fetching seats. The exact ordered
        # segment, its fare and the local departure day are checked below.
        qs = qs.filter(
            spec__stops__contains=[
                {"city": d.get("from", "Астрахань")},
                {"city": d.get("to", "Кизляр")},
            ]
        )
    qs = qs.prefetch_related(
        Prefetch(
            "seat_set",
            queryset=Seat.objects.filter(active=True)
            .select_related("order")
            .only(
                "trip_id",
                "active",
                "span",
                "seat",
                "units",
                "mass",
                "order__expires",
                "order__status",
            ),
        )
    )
    if d.get("driver"):
        qs = qs.filter(driver_id=d["driver"])
    candidates = qs
    if pk:
        qs = qs.filter(pk=pk)
    else:
        from datetime import date, datetime, time

        target = date.fromisoformat(d["date"]) if d.get("date") else localdate()
        midnight = datetime.combine(target, time.min, tzinfo=UTC)
        # UTC bounds include a full day of delay and all supported local offsets.
        qs = qs.filter(
            end__gte=midnight - timedelta(hours=38),
            start__lt=midnight + timedelta(hours=36),
        )
    for t in qs.order_by("start"):
        if (pk or not d.get("includeFull")) and (
            t.state.get("cancel") or not live(t.carrier)
        ):
            continue
        for pair, price in t.spec["fares"].items():
            a, b = map(int, pair.split("-"))
            if pk and d.get("pair") and pair != d["pair"]:
                continue
            start, end = [t.spec["stops"][i] for i in [a, b]]
            if not pk and (
                start["city"] != d.get("from", "Астрахань")
                or end["city"] != d.get("to", "Кизляр")
            ):
                continue
            when = local(start, t.state.get("delay", 0))
            if not pk and str(when.date()) != d.get("date", str(localdate())):
                continue
            if not pk and when.timestamp() * 1000 <= after:
                continue
            error = ""
            try:
                allowed(t, a)
            except Fault as exc:
                error = exc.body["error"]
            if error and not pk and not d.get("includeFull"):
                continue
            if t.state.get("cancel"):
                error = "Рейс отменён"
            elif when <= now():
                error = "Время отправления прошло"
            bus = t.spec["bus"]
            taken, free = availability(t, a, b)
            count = int(d.get("count", 1))
            shortage = not pk and (error or min(free, bus.get("limit", 16)) < count)
            if shortage and not d.get("includeFull"):
                continue
            if (
                shortage
                and not error
                and count > min(bus.get("limit", 16), len(set(bus["quota"])))
            ):
                error = "В этом автобусе недостаточно мест для группы"
            (unavailable if shortage else result).append(
                dict(
                    **overview(t),
                    a=a,
                    b=b,
                    price=price,
                    error=error,
                    taken=taken,
                    free=free,
                    space=min(
                        v // scale
                        for v, scale in zip(
                            capacity(
                                t,
                                a,
                                b,
                                loads=[
                                    s
                                    for s in t.seat_set.all()
                                    if not s.order.expires or s.order.expires > now()
                                ],
                            ),
                            (1, 10000),
                        )
                    ),
                )
            )
    stats = {
        c: (
            ratings(c)
            if any(not x["demo"] and x["company"] == c for x in result)
            else dict(reviews=[], boarded=0, answers=0, same=0, denied=0)
        )
        for c in {x["company"] for x in result}
    }
    for r in result:
        r.update(stats[r["company"]])
    if not result and not pk:
        for t in (
            candidates.filter(end__gte=midnight - timedelta(hours=38))
            .order_by("start")
            .iterator(chunk_size=40)
        ):
            for pair in t.spec["fares"]:
                a, b = map(int, pair.split("-"))
                if t.spec["stops"][a]["city"] == d.get("from", "Астрахань") and t.spec[
                    "stops"
                ][b]["city"] == d.get("to", "Кизляр"):
                    try:
                        allowed(t, a)
                    except Fault:
                        continue
                    departure = local(t.spec["stops"][a], t.state.get("delay", 0))
                    when = departure.date()
                    if (
                        when > target
                        and departure.timestamp() * 1000 > after
                        and availability(t, a, b)[1] >= int(d.get("count", 1))
                        and t.spec["bus"].get("limit", 16) >= int(d.get("count", 1))
                    ):
                        nearest.add(str(when))
    result.sort(key=lambda t: local(t["stops"][t["a"]], t["delay"]))
    return dict(
        items=result,
        nearest=sorted(nearest)[:4],
        **(dict(unavailable=unavailable) if d.get("includeFull") else {}),
    )


def card(o, u):
    from .checkout import checkout_card

    t = o.trip
    owner = o.buyer == u
    people = []
    parts = list(o.seat_set.select_related("order", "review").order_by("pk"))
    for s in parts:
        if not owner and s.person_id != u.pk:
            continue
        p = line(s)
        p.update(
            attendance=attendance(t, s),
            mine=s.person_id == u.pk,
            unclaimed=not s.person_id,
            active=s.active,
            reviewed=hasattr(s, "review"),
        )
        if owner and o.detail.get("ready") and not o.code and s.identity:
            from .common import read

            p["name"] = read(s.identity).get("name", "")
        if not o.code:
            p["code"] = ""
        project = t.state.get("replacement")
        if project:
            p["offer"] = next((z for z in project["offers"] if z["id"] == s.id), None)
        people.append(p)
    history = [
        dict(kind=e.kind, at=e.at)
        for e in t.event_set.filter(
            kind__in=["delay", "assign", "point", "replacement", "arrive", "depart"]
        ).order_by("-id")[:10]
    ]
    history.extend(
        dict(kind=j.payload.get("action"), at=j.created, text=j.payload.get("text"))
        for j in Job.objects.filter(
            trip=t, kind="sms", payload__order=o.pk, payload__user=u.pk, state="done"
        )
    )
    return dict(
        **{
            **outcome(o, parts),
            "first": people[0]["id"],
            "total": sum(s["fare"] for s in people if s["active"]),
        },
        people=people,
        checkout=checkout_card(o, owner),
        trip=overview(t),
        a=o.detail["a"],
        b=o.detail["b"],
        history=sorted(history, key=lambda event: event["at"], reverse=True),
        owner=owner,
        created=o.created,
    )


def order_summaries(qs, user):
    # The list only needs the passenger's leg and visible seats. Fetch these
    # in bulk, without per-order history, driver profiles or document data.
    seats = Seat.objects.only(
        "order_id", "person_id", "seat", "active", "state", "fare"
    ).order_by("pk")
    orders = (
        qs.exclude(status="expired")
        .exclude(status="cancelled", code="")
        .select_related("trip__carrier")
        .only(
            "buyer_id",
            "status",
            "code",
            "detail",
            "expires",
            "created",
            "trip__state",
            "trip__spec",
            "trip__carrier__name",
        )
        .prefetch_related(Prefetch("seat_set", queryset=seats, to_attr="parts"))
    )
    result = []
    for order in orders:
        visible = [
            s
            for s in order.parts
            if order.buyer_id == user.pk or s.person_id == user.pk
        ]
        if not visible:
            continue
        t = order.trip
        stops = t.spec["stops"]
        project = t.state.get("replacement") or {}
        pending = {
            offer["id"]
            for offer in project.get("offers", [])
            if offer["decision"] == "pending" and offer["new"]
        }
        result.append(
            {
                "id": order.pk,
                "status": order.status,
                "online": bool(order.detail.get("payment")),
                "awaiting": bool(order.detail.get("ready") and order.status == "hold"),
                "code": order.code,
                "expires": order.expires,
                "total": sum(s.fare for s in visible if s.active),
                "a": 0,
                "b": 1,
                "trip": {
                    "phase": t.state.get("phase"),
                    "delay": t.state.get("delay", 0),
                    "carrier": t.carrier.name,
                    "stops": [stops[order.detail[key]] for key in ("a", "b")],
                },
                "people": [
                    {
                        "seat": s.seat,
                        "active": s.active,
                        "needsReply": s.active
                        and s.pk in pending
                        and (
                            s.person_id == user.pk
                            or (s.person_id is None and order.buyer_id == user.pk)
                        ),
                        **{
                            k: bool(s.state.get(k))
                            for k in (
                                "board",
                                "exit",
                                "cancelled",
                                "absent",
                                "returning",
                                "ticket",
                            )
                        },
                    }
                    for s in visible
                ],
            }
        )
    return result


def query(path, d, u):
    if path == "waitlist":
        from .waitlist import listing

        return listing(u, d)
    if path == "shifts":
        from .shifts import listing

        return listing(u, d)
    if path == "notices":
        from .notices import feed

        return feed(u, d)
    if path == "orders" or path.startswith("orders/"):
        qs = (
            Order.objects.exclude(proposal__state__in=["open", "removed", "ended"])
            .filter(Q(buyer=u, source__in=["web", "extension"]) | Q(seat__person=u))
            .distinct()
            .order_by("-created")
        )
        if path == "orders" and d.get("summary") == "1":
            return order_summaries(qs, u)
        qs = qs.select_related("trip__carrier", "trip__driver")
        if path != "orders":
            return card(qs.get(pk=path.split("/")[1]), u)
        if d.get("active") == "1":
            # Delays can shift a trip by up to 24 hours. Include candidates
            # even if a more recent booking pushed them out of the history.
            qs = qs.filter(
                status="confirmed", trip__end__gte=now() - timedelta(days=1)
            ).exclude(trip__state__phase="done")
            return [card(o, u) for o in qs]
        return [card(o, u) for o in qs.exclude(status="expired")[:40]]
    if path == "personal":
        return dict(
            cases=list(u.case_set.values("id", "kind", "detail", "closed")),
            grants=[
                dict(token=i.id, ready=bool(i.used))
                for i in Invite.objects.filter(
                    role="companion", detail__owner=u.id, until__gt=now()
                )
            ],
        )
    if path == "driver":
        trips = (
            Trip.objects.filter(
                driver=u,
                carrier__member__user=u,
                carrier__member__active=True,
                carrier__member__role="driver",
            )
            .select_related("driver", "carrier")
            .order_by("start")
        )
        if d.get("carrier"):
            trips = trips.filter(carrier_id=d["carrier"])
        trips = trips.annotate(
            passengers=Count(
                "seat", filter=Q(seat__active=True, seat__order__status="confirmed")
            )
        )
        if d.get("history") == "1":
            trips = trips.filter(state__phase="done").order_by("-start")
        else:
            trips = trips.exclude(state__phase="done")
        return [
            {**overview(t), "passengers": t.passengers}
            for t in trips
            if not t.state.get("cancel")
        ][:60]
    if path == "applications":
        return list(
            Carrier.objects.filter(config__owner=u.pk)
            .order_by("-id")
            .values("id", "name", "state")
        )
    from .catalogue import catalogue
    from .subscriptions import access, features, public_plans, summary

    cat = catalogue()
    out = dict(stops=list(Directory.objects.values()))
    if path == "platform":
        require(u.admin)
        out.update(
            catalogue=dict(
                revision=cat.revision,
                generation=cat.generation,
                published=cat.published,
                draft=cat.draft or None,
            ),
            plans=public_plans(cat),
            carriers=[
                dict(
                    id=x.pk,
                    name=x.name,
                    state=x.state,
                    slots=b["slots"],
                    until=b["until"],
                    subscription=None if x.config.get("independent") else b,
                )
                for x in Carrier.objects.all()
                for b in [summary(x, cat)]
            ],
        )
        scope = {}
    elif path == "company":
        c = Carrier.objects.get(pk=d["id"])
        manager = member(u, c, "owner", "dispatch")
        require(
            manager
            or Member.objects.filter(
                carrier=c, user=u, editor=True, active=True
            ).exists()
        )
        trips = c.trip_set.select_related("carrier", "driver").order_by("start")
        out.update(
            features=features(c),
            canPublish=access(c),
            vehicles=list(c.vehicle_set.values()),
            members=list(
                c.member_set.filter(active=True).values(
                    "id", "role", "user_id", "user__name", "editor"
                )
            ),
            trips=[overview(t) for t in trips if not t.state.get("cancel")],
            patterns=[
                {**p, "revision": digest(p["spec"])} for p in c.pattern_set.values()
            ],
        )
        if not manager:
            return out
        scope = {"carrier": c}
        out.update(
            state=c.state,
            slots=c.slots,
            until=c.until,
            config={
                k: v for k, v in c.config.items() if k not in ["application", "owner"]
            },
        )
        owner = member(u, c, "owner")
        if owner:
            sub = summary(c, cat)
            out.update(
                plans=public_plans(cat, sub),
                subscription=sub,
                featured=cat.published["featured"],
                slots=sub["slots"],
                until=sub["until"],
            )
        if owner and "stats" in out["features"]:
            out.update(
                stats=ratings(c),
                orders=c.trip_set.filter(order__status="confirmed")
                .values("order")
                .count(),
                web=Order.objects.filter(
                    trip__carrier=c, source="web", status="confirmed"
                ).count(),
                missed=Seat.objects.filter(trip__carrier=c, state__absent=True).count(),
            )
    else:
        raise Fault()
    admin = path == "platform"
    limit = min(1000, max(80, int(d.get("limit", 80))))
    events = Event.objects.filter(**scope).order_by("-id")
    if not admin and not owner:
        events = events.exclude(
            kind__in=[
                "company/invoice",
                "company/trial",
                "company/void",
                "admin/adjust",
                "admin/invoice",
                "admin/pay",
                "admin/void",
            ]
        ).exclude(kind__startswith="subscription/")
    reviews = Review.objects.filter(**({"seat__trip__carrier": c} if scope else {}))
    cases = Case.objects.filter(**scope)
    jobs = Job.objects.filter(**scope)
    out.update(
        caseCount=cases.count(),
        openCaseCount=cases.filter(closed=False).count(),
        eventCount=events.count(),
        jobCount=jobs.exclude(state__in=["done", "backup", "obsolete"]).count(),
        receiptCount=jobs.filter(state__in=["done", "backup"]).count(),
    )
    out.update(
        invoices=list(Invoice.objects.filter(**scope).order_by("-id").values())
        if admin or owner
        else [],
        cases=list(cases.order_by("closed", "-id").values()[:limit]),
        events=list(
            events.values(
                "id",
                "actor_id",
                "kind",
                "info",
                "at",
                "trip_id",
                "carrier_id",
                *(["actor__name"] if admin else []),
            )[:limit]
        ),
        reviews=list(
            reviews.order_by("-id").values(
                "id",
                "seat_id",
                "driver_id",
                "score",
                "detail",
                "visible",
                "seat__trip_id",
                "seat__trip__carrier_id",
                "driver__name",
            )
        ),
        sms=Job.objects.filter(kind="sms", **scope).count(),
        smsUsed=Job.objects.filter(kind="sms", state="done", **scope).count(),
        errors=Job.objects.filter(kind="sms", state="failed", **scope).count(),
        failures=Job.objects.filter(state="failed", **scope).count(),
        receipts=list(
            Job.objects.filter(**scope, state__in=["done", "backup"])
            .order_by("-id")
            .values(
                "id",
                "kind",
                "state",
                "attempts",
                "receipt",
                "trip_id",
                "carrier_id",
                "created",
            )[:limit]
        ),
        jobs=list(
            Job.objects.filter(**scope)
            .exclude(state__in=["done", "backup", "obsolete"])
            .order_by(
                Priority(
                    When(state="failed", then=0),
                    When(state="waiting", then=1),
                    default=2,
                ),
                "due",
            )
            .values(
                "id",
                "kind",
                "state",
                "due",
                "deadline",
                "attempts",
                "trip_id",
                "created",
                "receipt",
                "carrier_id",
            )[:limit]
        ),
    )
    if not admin:
        for record in out["events"]:
            if record["kind"].startswith("admin/"):
                record["info"].pop("reason", None)
    return out
