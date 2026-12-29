import hashlib
import json
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet
from django.conf import settings
from django.db import transaction
from django.utils.timezone import now

from .models import Account, Case, Event, Member, Seat

cipher = Fernet((settings.DOC_KEY + "=").encode())


def seal(d):
    return cipher.encrypt(json.dumps(d).encode()).decode()


def read(s):
    return json.loads(cipher.decrypt(s.encode())) if s else {}


def digest(d):
    return hashlib.sha256(json.dumps(d, sort_keys=True).encode()).hexdigest()


class Fault(Exception):
    def __init__(self, msg="Нет доступа", code="DENIED", status=403):
        self.body = dict(error=msg, code=code)
        self.status = status


def check(ok, msg="Проверьте введённые данные", code="INVALID"):
    if not ok:
        raise Fault(msg, code, 409)


def phone(p):
    n = re.sub(r"\D", "", p)
    check(re.fullmatch("7[0-9]{10}", n), "Введите номер с +7")
    return n


def member(u, c, *roles):
    return Member.objects.filter(
        user=u, carrier=c, active=True, role__in=roles
    ).exists()


def require(ok):
    if not ok:
        raise Fault()


def staff(u, t):
    require(
        member(u, t.carrier, "owner", "dispatch")
        or (t.driver_id == u.id and member(u, t.carrier, "driver"))
    )


def bump(t):
    t.rev += 1
    t.state["updated"] = now().isoformat()
    t.save()


def message(t, kind, **payload):
    from .jobs import enqueue

    enqueue(t, kind, payload)


def rows(t):
    return (
        Seat.objects.select_related("order")
        .filter(trip=t, active=True)
        .order_by("seat", "id")
    )


def line(s):
    return dict(
        id=s.id,
        seat=s.seat,
        a=s.span.lower,
        b=s.span.upper,
        fare=s.fare,
        units=s.units,
        code=s.code,
        status=s.order.status,
        **{k: v for k, v in s.state.items() if k != "extension"},
        extended=bool(
            s.state.get("extension")
            and s.order.trip.order_set.filter(
                pk=s.state["extension"], status="confirmed"
            ).exists()
        ),
    )


def issue(t, u, kind, **detail):
    return Case.objects.create(
        carrier=t.carrier, trip=t, author=u, kind=kind, detail=detail
    )


def local(s, delay=0):
    return (datetime.fromisoformat(s["at"]) + timedelta(minutes=delay)).astimezone(
        ZoneInfo(s["zone"])
    )


def logged(u, key, op, d, fn):
    check(key and len(key) <= 100, "Нужен ключ операции")
    key = f"{u.id}:{key}"
    # Keep personal PINs out of persisted registration and invitation fingerprints.
    payload = (
        {k: v for k, v in d.items() if k != "pin"}
        if op in ("driver/register", "accept")
        else d
    )
    h = digest([op, payload])
    with transaction.atomic():
        current = Account.objects.select_for_update(no_key=True).get(pk=u.pk)
        require(current.epoch == u.epoch)
        e = Event.objects.filter(key=key).first()
        if e:
            check(e.digest == h, "Ключ операции уже использован", "KEY_REUSED")
            if "sealedToken" in e.result:
                return {"token": read(e.result["sealedToken"])}
            return e.result
        e = Event(key=key, actor=u, digest=h, kind=op)
        out = fn(e) or {}
        if e.trip_id and op not in (
            "holds",
            "ack",
            "contact",
            "shifts",
            "traveler-link",
        ):
            from .waitlist import distribute

            distribute(e.trip)
            if "rev" in out:
                out["rev"] = e.trip.rev
        e.result = {"sealedToken": seal(out["token"])} if "token" in out else out
        e.save()
        return out
