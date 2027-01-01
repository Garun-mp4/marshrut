"""Driver settings belong to a membership. Only explicit public fields leave it."""

import base64
import re
from datetime import timedelta
from io import BytesIO

from django.contrib.auth.hashers import check_password, make_password
from django.contrib.sessions.models import Session
from django.db import transaction
from django.utils.timezone import now
from PIL import Image

from .common import check, logged, read, require
from .models import Account, DriverPhoto, Event, Job, Member, Review


def validate_options(bus, c):
    for k, upper in [("limit", 16), ("cutoff", 1440), ("cancelMinutes", 1440)]:
        n = bus.get(k, 16 if k == "limit" else 0)
        check(type(n) is int and int(k == "limit") <= n <= upper)
    check(bus.get("payments", "") in ("", "Наличные", "Карта", "Наличные или карта"))
    if "plate" in bus:
        check(
            isinstance(bus["plate"], str)
            and 1 <= len(bus["plate"].strip()) <= 18
            and bus["model"].strip(),
            "Укажите модель и номер",
        )
    if bus.get("photo"):
        require(DriverPhoto.objects.filter(pk=bus["photo"], member__carrier=c).exists())


def photos(ids):
    return dict(
        DriverPhoto.objects.filter(pk__in=[i for i in ids if i]).values_list(
            "id", "jpeg"
        )
    )


def upload(m, raw):
    check(len(raw) < 600000)
    try:
        with Image.open(
            BytesIO(base64.b64decode(raw, validate=True)), formats=["JPEG"]
        ) as im:
            check(max(im.size) <= 1024)
            buf = BytesIO()
            im.convert("RGB").save(buf, format="JPEG", quality=84)
    except (OSError, ValueError, Image.DecompressionBombError):
        check(False, "Выберите другое фото")
    return DriverPhoto.objects.create(
        member=m, jpeg=base64.b64encode(buf.getvalue()).decode()
    ).pk


def card(m):
    p = m.workspace
    reviews = [
        {
            "text": r.detail.get("text"),
            "score": r.score,
            "ratings": r.detail.get("ratings"),
        }
        for r in Review.objects.filter(
            driver=m.user,
            seat__trip__carrier=m.carrier,
            visible=True,
            seat__trip__demo=False,
        ).order_by("-pk")
    ]
    return {
        "name": p.get("name") or m.user.name,
        "years": p.get("years"),
        "about": p.get("about", ""),
        "phone": (read(m.user.contact).get("phone", m.user.phone or ""))
        if p.get("showPhone")
        else "",
        "telegram": p.get("telegram", "") if p.get("showTelegram") else "",
        "avatar": photos([p.get("avatar")]).get(p.get("avatar")),
        "reviews": reviews,
    }


def public_card(t):
    m = Member.objects.filter(
        carrier=t.carrier, user=t.driver, active=True, role="driver"
    ).first()
    require(m and t.carrier.state == "active" and not t.state.get("cancel"))
    image = t.spec["bus"].get("photo")
    return dict(**card(m), vehiclePhoto=photos([image]).get(image))


def sessions(u):
    for s in Session.objects.filter(expire_date__gt=now()):
        data = s.get_decoded()
        if data.get("uid") == u.pk and data.get("epoch") == u.epoch:
            yield s, data


def security(r, u, d):
    with transaction.atomic():
        u = Account.objects.select_for_update().get(pk=u.pk, epoch=u.epoch)
        if d["op"] == "pin":
            check(
                Event.objects.filter(
                    actor=u, kind="pin-try", at__gt=now() - timedelta(minutes=10)
                ).count()
                < 5,
                "Повторите через 10 минут",
            )
            check(re.fullmatch(r"[0-9]{4,8}", d["pin"]), "Введите от 4 до 8 цифр")
            if u.admin:
                check(len(d["pin"]) == 8, "Для администратора нужно 8 цифр")
            Event.objects.create(actor=u, kind="pin-try")
            if not (
                check_password(d["old"], u.pin_hash)
                if u.pin_hash
                else check_password(d["old"], u.password)
            ):
                return {"error": "Неверный текущий PIN"}
            u.pin_hash = make_password(d["pin"])
        u.epoch += 1
        u.save(update_fields=["pin_hash", "epoch"])
        r.session["epoch"] = u.epoch
        Event.objects.create(actor=u, kind=d["op"])
    return {}


def workspace(r, u, d):
    m = (
        Member.objects.select_related("carrier", "user")
        .filter(user=u, role="driver", active=True, carrier_id=d["carrier"])
        .first()
    )
    if not m and r.method == "POST" and d.get("op") == "pin":
        require(
            Member.objects.filter(
                user=u, active=True, carrier_id=d["carrier"], role="owner"
            ).exists()
        )
        return security(r, u, d)
    if not m and r.method == "POST" and d.get("op") == "photo":
        m = Member.objects.filter(
            user=u, active=True, carrier_id=d["carrier"], role__in=["owner", "dispatch"]
        ).first()
    require(m)
    if r.method == "POST":
        op = d["op"]
        if op in ("pin", "close-sessions"):
            return security(r, u, d)

        def save(e):
            current = Member.objects.select_for_update().get(pk=m.pk, active=True)
            e.carrier = m.carrier
            if op == "photo":
                return {"id": upload(current, d["image"])}
            check(op == "settings")
            p = current.workspace
            check(
                d.get("revision", 0) == p.get("revision", 0),
                "Данные изменились. Обновите страницу",
            )
            for key, limit in [
                ("name", 70),
                ("about", 350),
                ("telegram", 32),
                ("avatar", 32),
            ]:
                if key in d:
                    value = d[key].strip()
                    check(len(value) <= limit)
                    p[key] = value
            if "years" in d:
                check(type(d["years"]) is int and 0 <= d["years"] <= 80)
                p["years"] = d["years"]
            for key in [
                "showPhone",
                "showTelegram",
                "confirmed",
                "cancel",
                "reminder",
                "ready",
            ]:
                if key in d:
                    check(type(d[key]) is bool)
                    p[key] = d[key]
            if p.get("avatar"):
                require(
                    DriverPhoto.objects.filter(member=current, pk=p["avatar"]).exists()
                )
            if p.get("showTelegram"):
                check(
                    re.fullmatch("[a-zA-Z0-9_]{5,32}", p.get("telegram", "")),
                    "Проверьте имя Telegram",
                )
            if p.get("ready"):
                check(p.get("name"), "Заполните имя")
            p["revision"] = p.get("revision", 0) + 1
            current.save(update_fields=["workspace"])
            return {"revision": p["revision"]}

        return logged(u, r.headers.get("Idempotency-Key"), "work/" + op, d, save)
    if d.get("sessions"):
        return {
            "sessions": [
                {
                    "current": s.pk == r.session.session_key,
                    "agent": x.get("agent"),
                    "since": x.get("since"),
                }
                for s, x in sessions(u)
            ],
            "customPin": bool(u.pin_hash),
        }
    p = m.workspace
    trips = m.carrier.trip_set.filter(driver=u)
    alerts = [
        {"trip": j.trip_id, "kind": j.payload["action"], "time": j.created}
        for j in Job.objects.filter(
            trip__in=trips,
            kind="ticket",
            payload__action__in=[k for k in ("confirmed", "cancel") if p.get(k, True)],
        ).order_by("-id")[:30]
    ]
    if p.get("reminder", True):
        for t in trips.filter(start__range=(now(), now() + timedelta(hours=1))):
            if not t.state.get("cancel"):
                alerts.insert(0, {"trip": t.id, "kind": "reminder", "time": t.start})
    vehicles = (
        list(m.carrier.vehicle_set.order_by("-id").values("id", "spec"))
        if d.get("fleet")
        else []
    )
    if not m.editor:
        assigned = set(trips.values_list("vehicle_id", flat=True))
        vehicles = [v for v in vehicles if v["id"] in assigned]
    return {
        "p": p,
        "editor": m.editor,
        "public": card(m),
        "alerts": alerts,
        "vehicles": vehicles,
        "photos": photos([v["spec"].get("photo") for v in vehicles]),
    }
