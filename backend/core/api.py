import json
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework.decorators import api_view

from .common import Fault, check, digest, logged, logged_as, phone, require, staff
from .driver import manifest, mark
from .models import Account, Challenge, Invite, Trip, now


@transaction.atomic
def auth(r, op, d):
    check(op in ("auth/challenges", "auth/verify", "auth/logout", "auth/change"))
    if op == "auth/challenges":
        n = phone(d["phone"])
        ip = r.META.get("REMOTE_ADDR", "")
        dev = d["device"]
        recent = Challenge.objects.filter(created__gt=now() - timedelta(minutes=5))
        check(
            recent.filter(phone=n).count() < 8
            and recent.filter(device=dev).count() < 12
            and recent.filter(address=ip).count() < 150,
            "Лимит кодов. Повторите через 5 минут",
        )
        code = str(secrets.randbelow(900000) + 100000)
        c = Challenge(phone=n, address=ip, device=dev)
        c.digest = digest([c.id, code])
        c.save()
        return dict(id=c.id, demo=code)
    if op == "auth/logout":
        r.session.flush()
        return {}
    c = Challenge.objects.select_for_update().get(pk=d["id"], device=d["device"])
    check(
        not c.used and c.attempts < 5 and c.created > now() - timedelta(minutes=3),
        "Запросите новый код",
    )
    c.attempts += 1
    u = Account.objects.filter(phone=c.phone).first()
    if c.digest != digest([c.id, d["code"]]) or (
        u
        and u.has_staff_pin
        and not (
            check_password(str(d.get("pin", "")), u.pin_hash)
            if u.pin_hash
            else not u.admin and d.get("pin") == "2718"
        )
    ):
        c.save()
        return {"error": "Неверный код или PIN"}
    c.used = True
    c.save()
    if op == "auth/change":
        check(not u, "Номер уже используется")
        u = Account.objects.select_for_update().get(
            pk=r.session["uid"], epoch=r.session["epoch"]
        )
        old = Challenge.objects.select_for_update().get(
            pk=d["old"], device=d["device"], phone=u.phone
        )
        check(
            not old.used
            and old.attempts < 5
            and old.created > now() - timedelta(minutes=3),
            "Запросите новые коды",
        )
        old.attempts += 1
        if old.digest != digest([old.id, d["oldCode"]]):
            old.save()
            return {"error": "Неверный код прежнего номера. Запросите новые коды"}
        old.used = True
        old.save()
        u.phone = c.phone
        u.epoch += 1
        u.save()
        from .models import Event

        Event.objects.create(actor=u, kind="phone-change")
    if not u:
        u = Account.objects.create(phone=c.phone, name="Пассажир")
    r.session.flush()
    r.session.update(
        dict(
            uid=u.pk,
            epoch=u.epoch,
            agent=r.META.get("HTTP_USER_AGENT", "")[:160],
            since=now().isoformat(),
        )
    )
    return dict(id=u.pk)


def me(u):
    if not u:
        return {}
    from .common import read

    return dict(
        id=u.id,
        phone=u.phone,
        name=u.name,
        admin=u.admin,
        hasStaffPin=u.has_staff_pin,
        profile=read(u.profile),
        prefs=u.prefs,
        roles=list(
            u.member_set.filter(active=True).values(
                "role", "carrier_id", "carrier__name", "editor"
            )
        ),
    )


# The versioned, hand-authored contract also defines the allowed methods.
ENDPOINTS = json.loads(
    (settings.BASE / "docs" / "openapi.json").read_text(encoding="utf-8")
)["paths"]


def execute(r, path):
    segments = path.split("/")
    if len(segments) > 1 and segments[0] in ("trips", "orders", "offers"):
        segments[1] = "{id}"
    endpoint = ENDPOINTS.get("/" + "/".join(segments))
    if not endpoint:
        raise Fault("Такого адреса нет", "NOT_FOUND", 404)
    if r.method.lower() not in endpoint:
        raise Fault("Метод не поддерживается", "METHOD", 405)
    post = r.method == "POST"
    d = r.data if post else r.GET.dict()
    if path.startswith("auth/") and post:
        return auth(r, path, d)
    if path == "driver-card" and not post:
        from .workspace import public_card

        return public_card(Trip.objects.get(pk=d["trip"]))
    parts = path.split("/")
    if path == "cities":
        from .models import Directory

        return sorted(set(Directory.objects.values_list("detail__city", flat=True)))
    if path == "trips" or parts[-1] == "availability":
        from .public import search

        return search(d, int(parts[1]) if len(parts) > 1 else None)
    if post and path in ("holds", "orders"):
        from .commands import command

        result = logged_as(
            r.session.get("uid"),
            r.session.get("epoch", 0),
            r.headers.get("Idempotency-Key"),
            path,
            d,
            lambda e: command(path, e.actor, d, e),
        )
        # A retry replays the original deadline, never the original clock.
        return {**result, "now": now().isoformat()} if path == "holds" else result
    u = Account.objects.filter(
        pk=r.session.get("uid"), epoch=r.session.get("epoch", 0)
    ).first()
    if path == "me":
        return me(u)
    if path.startswith("admin/") or path == "platform":
        require(u and u.admin)
    if path == "work":
        from .workspace import workspace

        require(u)
        return workspace(r, u, d)
    if not u and (
        path in ("sync", "stop-events") or path.endswith(("/manifest", "/phone-orders"))
    ):
        raise Fault("Сеанс истёк. Войдите снова", "SESSION_EXPIRED", 401)
    require(u)
    if path == "invite-preview":
        # The token stays in the POST body. Preview never consumes the invitation.
        invite = (
            Invite.objects.select_related("carrier")
            .filter(pk=d["token"], phone=u.phone)
            .first()
        )
        if not invite:
            raise Fault("Проверьте ссылку и номер, на который пришло приглашение")
        check(not invite.used_id, "Это приглашение уже принято")
        check(invite.until > now(), "Срок приглашения истёк. Попросите новую ссылку")
        return {
            "role": invite.role,
            "company": invite.carrier.name if invite.carrier else "",
            "editor": bool(invite.detail.get("editor")),
            "until": invite.until,
        }
    if not post:
        if parts[-1] == "manifest":
            with transaction.atomic():
                return manifest(
                    Trip.objects.select_for_update().get(pk=parts[1]),
                    u,
                    r.headers.get("X-Manifest-Device", d.get("device", "")),
                )
        from .public import query

        if path == "shifts":
            d["device"] = r.headers.get("X-Manifest-Device", "")
        return query(path, d, u)

    def call(e):
        if path in ("sync", "stop-events"):
            t = Trip.objects.select_for_update().get(pk=d["trip"])
            e.trip = t
            e.carrier = t.carrier
            return mark(t, u, d, e)
        from .commands import command

        return command(path, u, d, e)

    try:
        result = logged(u, r.headers.get("Idempotency-Key"), path, d, call)
        if path == "contact":
            from .common import read
            from .models import Seat

            s = Seat.objects.select_related("order", "trip").get(pk=result["seat"])
            staff(u, s.trip)
            contact = read(s.order.detail.get("contact"))
            return dict(
                name=contact.get("name") or read(s.identity).get("name", ""),
                phone=contact.get("phone") or s.order.buyer.phone,
            )
        if path == "admin/inspect":
            from .common import read
            from .models import Carrier

            require(u.admin)
            return {
                "details": read(
                    Carrier.objects.get(pk=result["inspected"]).config.get(
                        "application"
                    )
                )
            }
        return result
    except Fault as ex:
        if path == "sync":
            t = Trip.objects.get(pk=d["trip"])
            if t.driver == u or u.member_set.filter(carrier=t.carrier).exists():
                from .models import Case

                operation = digest([r.headers.get("Idempotency-Key"), d])
                with transaction.atomic():
                    Trip.objects.select_for_update().get(pk=t.pk)
                    Case.objects.get_or_create(
                        trip=t,
                        carrier=t.carrier,
                        author=u,
                        kind="Спорная отметка",
                        detail__operation=operation,
                        defaults={
                            "detail": dict(
                                operation=operation,
                                reason=ex.body["error"],
                                seq=d.get("seq"),
                                seatId=d.get("seatId"),
                                action=d.get("kind"),
                                index=d.get("index"),
                                at=d.get("at"),
                            )
                        },
                    )
        raise


@api_view(["GET", "POST"])
@ensure_csrf_cookie
@csrf_protect
def api(request, path):
    try:
        response = JsonResponse(execute(request, path), safe=False)
    except Fault as ex:
        response = JsonResponse(
            {
                **ex.body,
                "actions": ["refresh", "retry"] if ex.status == 409 else ["login"],
            },
            status=ex.status,
        )
    except IntegrityError:
        response = JsonResponse(
            dict(error="Место или ресурс уже заняты. Обновите список", code="CONFLICT"),
            status=409,
        )
    except (
        ObjectDoesNotExist,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        AttributeError,
    ):
        response = JsonResponse(
            dict(error="Проверьте данные и доступ", code="INVALID"), status=400
        )
    response["Cache-Control"] = "no-store"
    return response
