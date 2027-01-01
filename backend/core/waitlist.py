"""Allocate offers under the same trip lock and exclusion as ordinary holds."""

from datetime import timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import connection
from django.db.models import Count, Q
from django.utils.timezone import now

from .booking import allowed, capacity, cost, release, reserve, visit_start
from .common import Fault, bump, check, local, require
from .models import Job, Notice, Order, Proposal, Request
from .notices import leg


def window(t, a):
    stops = t.spec["stops"]
    delay = t.state.get("delay", 0)
    return min(
        local(stops[visit_start(t, a)], delay),
        local(stops[a], delay) - timedelta(minutes=t.spec["bus"].get("cutoff", 0)),
    )


def pick(bus, count, together, available):
    run = []
    for row in bus["rows"]:
        if together:
            run = []
        for n in row:
            if n > 0 and n in available:
                run.append(n)
                if len(run) == count:
                    return run
            elif together:
                run = []
    return []


def possible(t, r):
    bus = t.spec["bus"]
    units = r.bags + 2 * r.large
    space, mass = capacity(t, r.a, r.b, loads=[])
    return (
        r.count <= bus.get("limit", 16)
        and units <= space
        and units * 10000 <= mass
        and pick(bus, r.count, r.together, set(bus["quota"]))
    )


def match(t, r, loads):
    bus = t.spec["bus"]
    units = r.bags + 2 * r.large
    space, mass = capacity(t, r.a, r.b, loads=loads)
    if units > space or units * 10000 > mass:
        return []
    available = set(bus["quota"]) - {
        s.seat for s in loads if s.span.lower < r.b and s.span.upper > r.a
    }
    return pick(bus, r.count, r.together, available)


def announce(t, r, title, text, answer=False):
    source = f"wait:{r.id}:{r.state}"
    snapshot = dict(**leg(t, r.a, r.b), request=r.id, title=title, text=text)
    Notice.objects.get_or_create(
        recipient_id=r.user_id,
        source=source,
        defaults=dict(trip=t, kind="wait", snapshot=snapshot, actionable=answer),
    )
    if r.user.prefs.get("sms", True):
        Job.objects.get_or_create(
            key=source,
            defaults=dict(
                trip=t,
                carrier_id=t.carrier_id,
                kind="sms",
                payload=dict(
                    action="wait",
                    user=r.user_id,
                    request=r.pk,
                    text=f"{title}. {snapshot['route']}. {text}",
                ),
            ),
        )


def finish(t, r, state, reason):
    if r.state == "offered":
        Proposal.objects.filter(request=r, state="open").update(
            state=state, ended=now()
        )
        Notice.objects.filter(
            recipient_id=r.user_id, source=f"wait:{r.pk}:offered"
        ).update(actionable=False, resolution=reason)
    r.state = state
    r.reason = reason
    r.save(update_fields=["state", "reason"])
    announce(t, r, "Лист ожидания", reason)


def end_hold(o, state, reason):
    if not o.detail.get("request"):
        return
    r = Request.objects.select_related("user").get(id=o.detail["request"])
    if r.state == "offered":
        finish(o.trip, r, state, reason)


def lock_buyers(users):
    # Account locks are taken before trip locks by logged(). Use a separate,
    # ordered transaction lock for the cross-trip limit, including the worker.
    with connection.cursor() as c:
        c.execute(
            "SELECT pg_advisory_xact_lock(x) FROM unnest(%s::bigint[]) AS x ORDER BY x",
            [sorted(set(users))],
        )


def distribute(t, buyer=None):
    queue = list(
        Request.objects.filter(trip=t, state__in=["queued", "offered"])
        .select_related("user", "proposal__order")
        .order_by("created", "id")
    )
    if queue or buyer:
        lock_buyers([r.user_id for r in queue] + ([buyer] if buyer else []))
    if not queue:
        return
    loads = list(
        t.seat_set.filter(active=True).only(
            "trip_id", "seat", "span", "units", "mass", "order_id"
        )
    )
    counts = dict(
        Order.objects.filter(
            buyer_id__in={r.user_id for r in queue},
            status__in=["hold", "waiting"],
            expires__gt=now(),
        )
        .values_list("buyer_id")
        .annotate(n=Count("pk"))
    )
    for r in queue:
        end = window(t, r.a)
        reason = ""
        if t.state.get("cancel"):
            reason = "Рейс отменён. Выберите другой выезд."
        elif (
            end <= now()
            or visit_start(t, r.a) in t.state.get("visited", [])
            or t.state.get("phase") == "done"
        ):
            reason = "Продажа на этой остановке завершена."
        elif not possible(t, r):
            reason = "Изменились схема или квота. Выберите новые условия."
        if r.state == "offered":
            o = r.proposal.order
            detail = r.proposal.detail
            if r.proposal.until <= now():
                reason = "Срок предложения истёк. Можно записаться заново."
            elif (
                end < r.proposal.until
                or not set(detail["numbers"]) <= set(t.spec["bus"]["quota"])
                or detail["total"] != estimate(t, r)
            ):
                reason = "Условия продажи изменились. Проверьте рейс заново."
            if reason:
                o.trip = t
                release(o, "expired")
                loads = [s for s in loads if s.order_id != o.id]
                counts[r.user_id] = max(0, counts.get(r.user_id, 0) - 1)
                bump(t)
            else:
                continue
        if reason:
            finish(t, r, "ended", reason)
            continue
        try:
            allowed(t, r.a)
        except Fault:
            continue
        if counts.get(r.user_id, 0) >= 3:
            continue
        from .checkout import blocked

        if settings.SALES_PAUSED or settings.PREPAY and blocked(t, r.user_id):
            continue
        numbers = match(t, r, loads)
        if not numbers:
            continue
        items = [
            dict(
                seat=n,
                bags=min(4, max(r.bags - i * 4, 0)),
                large=min(4, max(r.large - i * 4, 0)),
            )
            for i, n in enumerate(numbers)
        ]
        hold = reserve(t, r.user, dict(a=r.a, b=r.b, items=items), "web")
        o = Order.objects.get(id=hold["id"])
        o.expires = min(
            o.expires, end, now() + timedelta(seconds=settings.WAIT_SECONDS)
        )
        o.detail["request"] = r.pk
        o.save(update_fields=["expires", "detail"])
        parts = list(o.seat_set.order_by("pk"))
        loads.extend(parts)
        counts[r.user_id] = counts.get(r.user_id, 0) + 1
        Proposal.objects.create(
            request=r,
            order=o,
            until=o.expires,
            detail=dict(
                items=items,
                numbers=numbers,
                total=hold["total"],
                prices=[s.fare for s in parts],
            ),
        )
        r.state = "offered"
        r.save(update_fields=["state"])
        until = o.expires.astimezone(ZoneInfo(t.spec["stops"][r.a]["zone"]))
        announce(
            t,
            r,
            "Освободились места",
            f"№ {', '.join(map(str, numbers))} · {hold['total'] / 100:g} ₽. Примите до {until:%d.%m %H:%M:%S} по месту посадки.",
            True,
        )


def estimate(t, r):
    return (
        cost(t, r.a, r.b) * r.count + (r.bags + 2 * r.large) * t.spec["bus"]["bagPrice"]
    )


def request_change(t, u, d):
    action = d["action"]
    check(action in ("join", "edit", "cancel", "decline", "accept"))
    if action == "accept":
        r = Request.objects.select_related("proposal__order").get(
            user=u, trip=t, pk=d["id"], state="offered"
        )
        p = r.proposal
        o = p.order
        check(
            o.status == "hold" and p.until > now() and p.state == "open",
            "Предложение истекло",
        )
        allowed(t, r.a)
        if not o.detail.get("accepted"):
            o.detail["accepted"] = True
            o.expires = p.until = min(window(t, r.a), now() + timedelta(minutes=10))
            o.save()
            p.save()
            bump(t)
        return dict(id=o.pk, until=o.expires.isoformat())
    if action != "join":
        r = Request.objects.get(user=u, trip=t, pk=d["id"])
        check(
            r.state == ("offered" if action == "decline" else "queued"),
            "Заявка изменилась. Проверьте предложение",
            "VERSION_CONFLICT",
        )
        if action == "decline":
            o = r.proposal.order
            o.trip = t
            check(o.status == "hold" and o.expires > now(), "Предложение уже завершено")
            release(o, "cancelled")
            bump(t)
        finish(
            t,
            r,
            "removed",
            "Заявка заменена"
            if action == "edit"
            else "Вы отказались от предложения"
            if action == "decline"
            else "Вы сняли заявку",
        )
        if action != "edit":
            return dict(id=r.id)
    check(
        all(type(d[k]) is int for k in ("a", "b", "count", "bags", "large"))
        and type(d["together"]) is bool
    )
    a, b = d["a"], d["b"]
    check(
        0 <= a < b < len(t.spec["stops"])
        and 1 <= d["count"] <= 16
        and all(0 <= d[k] <= 4 * d["count"] for k in ("bags", "large"))
    )
    if action == "edit":
        require((a, b) == (r.a, r.b))
        check(
            (r.count, r.together, r.bags, r.large)
            != (d["count"], d["together"] and d["count"] > 1, d["bags"], d["large"]),
            "Условия не изменились. Ваш приоритет сохранён.",
        )
    allowed(t, a)
    data = dict(
        trip=t,
        user=u,
        a=a,
        b=b,
        count=d["count"],
        bags=d["bags"],
        large=d["large"],
        together=d["together"] and d["count"] > 1,
    )
    r = Request(**data)
    check(possible(t, r), "В этом автобусе такой набор невозможен. Измените условия.")
    check(
        not Request.objects.filter(**data, state__in=["queued", "offered"]).exists(),
        "Такая заявка уже есть в «Моих поездках»",
    )
    check(
        not match(t, r, list(t.seat_set.filter(active=True))),
        "Места доступны. Вернитесь к выбору мест",
        "AVAILABLE",
    )
    r.estimate = estimate(t, r)
    check(
        r.estimate == d["estimate"] and t.rev == d["rev"],
        "Рейс изменился. Проверьте стоимость и наличие мест",
        "VERSION_CONFLICT",
    )
    r.save()
    announce(
        t,
        r,
        "Заявка принята",
        "Если появятся подходящие места, вы получите предложение. Брони пока нет.",
    )
    return dict(id=r.pk)


def listing(u, d):
    qs = (
        Request.objects.filter(user=u)
        .select_related("trip", "proposal__order")
        .order_by("-id")
    )
    if d.get("id"):
        qs = qs.filter(pk=d["id"])
    items = []
    for r in qs:
        item = dict(
            id=r.id,
            trip=r.trip_id,
            created=r.created,
            a=r.a,
            b=r.b,
            count=r.count,
            together=r.together,
            bags=r.bags,
            large=r.large,
            state=r.state,
            reason=r.reason,
            estimate=r.estimate,
            **leg(r.trip, r.a, r.b),
        )
        if hasattr(r, "proposal"):
            p = r.proposal
            item["offer"] = dict(
                **p.detail,
                until=p.until,
                accepted=bool(p.order.detail.get("accepted")),
                id=p.order_id,
                state=p.state,
                status=p.order.status,
            )
        items.append(item)
    if d.get("id"):
        require(items)
    return dict(user=u.pk, items=items, now=now())


def demand(t):
    return list(
        Request.objects.filter(trip=t, state__in=["queued", "offered"])
        .values("a", "b")
        .annotate(
            requests=Count("id", filter=Q(state="queued")),
            offers=Count("id", filter=Q(state="offered")),
        )
        .order_by("a", "b")
    )
