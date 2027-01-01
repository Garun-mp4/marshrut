from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils.timezone import localdate, now

from .common import Fault, check, message
from .models import Carrier, Directory, Member, Resource, Trip, Vehicle
from .subscriptions import access, features, moment, window_limit


def seats(bus):
    return [n for row in bus["rows"] for n in row if n > 0]


def vehicle(c, d):
    from .workspace import validate_options

    validate_options(d, c)
    ns = seats(d)
    check(
        len(ns) == len(set(ns)) == d["count"] and 0 < len(ns) <= 80 and max(ns) <= 999,
        "Сверьте число кресел и уникальность номеров",
    )
    check(
        all(
            1 <= len(row) <= 6 and all(type(n) is int and n >= -2 for n in row)
            for row in d["rows"]
        )
    )
    check(
        set(d["quota"]) <= set(ns)
        and d["name"].strip()
        and all(
            type(d[k]) is int and 0 <= d[k] <= 10000000
            for k in ["units", "mass", "bagPrice"]
        )
    )
    return Vehicle.objects.create(carrier=c, spec=d)


def live(c):
    return c.state == "active" and access(c) and not c.config.get("suspended")


def vehicle_key(v):
    plate = v.spec.get("plate") or v.spec.get("name", "").partition(" · ")[2]
    return "".join(plate.upper().split())


def resources(t):
    period = (t.start, t.end + timedelta(minutes=30))
    t.resource_set.all().delete()
    # Versions of the same vehicle share its first resource key, including old trips.
    plate = vehicle_key(t.vehicle)
    identity = t.vehicle_id
    if plate:
        versions = [
            v.id for v in t.carrier.vehicle_set.all() if vehicle_key(v) == plate
        ]
        identity = min(versions)
        check(
            not Resource.objects.filter(
                key__in=["vehicle:" + str(i) for i in versions], period__overlap=period
            ).exists(),
            "Автобус с этим номером уже на линии",
        )
    for key in ["driver:" + str(t.driver_id), "vehicle:" + str(identity)]:
        check(
            not Resource.objects.filter(key=key, period__overlap=period).exists(),
            "Водитель или автобус уже на линии. Учтите 30 минут на оборот",
        )
        Resource.objects.create(trip=t, key=key, period=period)
    carrier = Carrier.objects.select_for_update().get(pk=t.carrier_id)
    limit = window_limit(carrier, *period)
    for i in range(1, limit + 1):
        key = f"slot:{t.carrier_id}:{i}"
        if not Resource.objects.filter(key=key, period__overlap=period).exists():
            Resource.objects.create(trip=t, key=key, period=period)
            t.slot = i
            t.save(update_fields=["slot"])
            return
    check(False, "Нужен ещё один слот на это время")


def prepare(c, d, day):
    v = Vehicle.objects.get(pk=d["vehicle"], carrier=c)
    driver = Member.objects.get(
        user_id=d["driver"], carrier=c, active=True, role="driver"
    ).user
    prev = None
    stops = []
    for x in d["stops"]:
        info = Directory.objects.get(pk=x["id"]).detail
        dt = datetime.fromisoformat(str(day) + "T" + x["time"]).replace(
            tzinfo=ZoneInfo(info["zone"])
        ) + timedelta(days=int(x.get("offset", 0)))
        if prev is not None:
            check(dt > prev, "Время должно возрастать с учётом часовых поясов")
        else:
            start = dt
        stops.append(dict(**info, id=x["id"], at=dt.isoformat()))
        prev = dt
    check(len(stops) >= 2 and d["fares"])
    for pair, cost in d["fares"].items():
        a, b = map(int, pair.split("-"))
        check(
            0 <= a < b < len(stops)
            and type(cost) is int
            and 0 < cost <= 100000000
            and stops[a]["city"] != stops[b]["city"]
        )
    return v, driver, stops, start, dt


def validate_pattern(c, spec):
    first = max(localdate(), date.fromisoformat(spec["from"]))
    last = date.fromisoformat(spec["to"])
    days = spec.get("days")
    check(
        isinstance(days, list)
        and days
        and all(type(x) is int and 0 <= x <= 6 for x in days),
        "Выберите дни недели",
    )
    skipped = set(spec.get("except", []))
    # Validate even paused templates and those beyond the publication window.
    day = first
    while day <= last:
        if day.weekday() in days and str(day) not in skipped:
            _, _, _, start, _ = prepare(c, spec, day)
            if start > now():
                return
        if day == last:
            break
        day += timedelta(days=1)
    check(False, "В указанном периоде нет будущих выездов")


@transaction.atomic
def publish(c, d, day, pattern=None, demo=True):
    c = Carrier.objects.select_for_update().get(pk=c.pk)
    if pattern:
        if "schedule" not in features(c):
            return
        # A worker can have read the pattern before a concurrent pause or edit.
        # All schedule changes take the same carrier lock first.
        if not c.pattern_set.filter(pk=pattern.pk, paused=False, spec=d).exists():
            return
        if Trip.objects.filter(pattern=pattern, day=day).exists():
            return
    check(live(c), "Публикации приостановлены")
    v, driver, stops, start, dt = prepare(c, d, day)
    future = c.billing.get("next")
    if (
        pattern
        and future
        and start >= moment(future["start"])
        and "schedule" not in future["plan"]["features"]
    ):
        return
    if pattern and start <= now():
        return
    if demo and pattern is None and not d.get("seed"):
        check(start > now(), "Выберите будущее время отправления")
    t = Trip.objects.create(
        day=day,
        pattern=pattern,
        vehicle=v,
        driver=driver,
        carrier=c,
        start=start,
        end=dt,
        demo=demo,
        spec=dict(stops=stops, fares=d["fares"], bus=v.spec),
        state=dict(index=0, phase="ready", delay=0, updated=now().isoformat()),
    )
    resources(t)
    message(t, "crew")
    return t


def generate(p, *, background=False):
    d = p.spec
    if p.paused:
        return
    today = localdate()
    failure = None
    existing = set(p.trip_set.filter(day__gte=today).values_list("day", flat=True))
    for delta in range(30):
        day = today + timedelta(days=delta)
        if (
            day not in existing
            and d["from"] <= str(day) <= d["to"]
            and day.weekday() in d["days"]
            and str(day) not in d.get("except", [])
        ):
            try:
                publish(p.carrier, d, day, p)
            except Fault as exc:
                # Interactive publication is atomic. The rolling window must
                # still fill later free days if a single day is occupied.
                if not background:
                    raise
                if failure is None:
                    failure = exc
    if failure:
        raise failure
