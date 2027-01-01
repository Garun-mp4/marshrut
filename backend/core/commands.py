import re
from datetime import timedelta

from django.contrib.auth.hashers import make_password
from django.utils.timezone import now

from .auth import invitations, recipient
from .booking import change, expire, finalize, identity, reserve, sale_queue
from .booking_reads import lock_trip
from .common import bump, check, digest, issue, member, require, seal, staff
from .models import (
    Carrier,
    Case,
    Directory,
    Invite,
    Invoice,
    Job,
    Member,
    Order,
    Pattern,
    Plan,
    Review,
    Seat,
    Trip,
)
from .operations import dispatch
from .schedule import generate, publish, validate_pattern, vehicle


def command(path, u, d, e):
    parts = path.split("/")
    op = parts[-1]
    e.info = {
        k: d[k]
        for k in ("reason", "seatId", "rev", "index", "minutes", "driver", "vehicle")
        if k in d
    }
    if op in ("decision", "manual-decision"):
        e.info["accept"] = d["accept"]
    if path.startswith("finance/") or op in ("payments", "refunds"):
        e.info = {}
        from .checkout import handle

        return handle(u, path, d, e)
    if path == "shifts":
        from .shifts import reconcile

        return reconcile(u, d, e)
    if path == "notices/read":
        from .notices import mark_read

        return mark_read(u, d)
    if path == "contact":
        s = Seat.objects.select_related("trip").get(
            pk=d["seatId"], active=True, order__status="confirmed"
        )
        staff(u, s.trip)
        check(d["reason"].strip())
        e.trip = s.trip
        e.carrier = s.trip.carrier
        return {"seat": s.pk}
    if path == "traveler-link":
        s = Seat.objects.select_for_update().get(
            pk=d["seatId"], active=True, person=None, order__status="confirmed"
        )
        require(s.order.buyer == u)
        token = Invite.objects.create(
            **recipient(d["email"]),
            role="traveler",
            until=now() + timedelta(days=1),
            detail={"seat": s.pk, "issuedBy": e.key},
        )
        return {"token": token.pk}
    if path == "profile":
        if "prefs" in d:
            u.prefs = d["prefs"]
        if "identity" in d:
            u.profile = seal(identity(d["identity"])) if d["identity"] else ""
        fields = [
            k
            for k in ("prefs", "profile")
            if ("identity" if k == "profile" else k) in d
        ]
        u.save(update_fields=fields)
        return
    if path == "driver/register":
        # logged() locks the account, including across different retry keys.
        check(
            not u.member_set.filter(role="driver", active=True).exists(),
            "Панель водителя уже доступна",
        )
        name = " ".join(d["name"].split())
        years = d["years"]
        check(
            2 <= len(name) <= 70 and any(c.isalpha() for c in name),
            "Укажите имя водителя",
        )
        check(type(years) is int and 0 <= years <= 80, "Проверьте стаж")
        if not u.has_staff_pin:
            check(
                re.fullmatch(r"[0-9]{4,8}", d.get("pin", "")),
                "Придумайте PIN из 4–8 цифр",
            )
            u.pin_hash = make_password(d["pin"])
            u.save(update_fields=["pin_hash"])
        if not u.name or u.name == "Пассажир":
            u.name = name
            u.save(update_fields=["name"])
        c = Carrier.objects.create(
            name=name, state="active", config={"independent": u.pk}
        )
        Member.objects.create(
            carrier=c,
            user=u,
            role="driver",
            editor=True,
            workspace={"name": name, "years": years},
        )
        e.carrier = c
        return {"carrier": c.id}
    if path == "apply":
        name, details = d["name"].strip(), d["details"].strip()
        check(name and details, "Укажите название компании и сведения о маршруте")
        check(
            not Carrier.objects.filter(
                config__owner=u.pk, state="pending", name__iexact=name
            ).exists(),
            "Заявка на эту компанию уже на проверке",
        )
        c = Carrier.objects.create(
            name=name, config={"application": seal(details), "owner": u.pk}
        )
        e.carrier = c
        return {"id": c.id}
    if path == "accept":
        inv = invitations(u).select_for_update().get(pk=d["token"])
        check(
            not inv.used and inv.until > now(), "Приглашение использовано или истекло"
        )
        inv.used = u
        if inv.role == "traveler":
            t = Trip.objects.select_for_update().get(seat__pk=inv.detail["seat"])
            s = Seat.objects.select_for_update().get(
                pk=inv.detail["seat"],
                person=None,
                active=True,
                order__status="confirmed",
            )
            s.person = u
            s.save(update_fields=["person"])
            from .common import message
            from .notices import publish as publish_notice
            from .notices import resolve as resolve_notice

            resolve_notice(t, "Ответ за это место передан пассажиру", s.pk)
            message(t, "transfer", seat=s.id, order=s.order_id)
            if t.state.get("replacement"):
                publish_notice(t, "offer", f"transfer:{t.rev}", {}, selected=[s])
            bump(t)
        elif inv.role == "companion":
            inv.detail["identity"] = seal(identity(d["identity"]))
        else:
            if not u.has_staff_pin:
                check("pin" in d, "Задайте личный PIN")
            if "pin" in d:
                u.refresh_from_db(fields=["pin_hash"])
                check(not u.has_staff_pin, "PIN уже установлен. Откройте ссылку заново")
                check(
                    re.fullmatch(r"[0-9]{4,8}", d["pin"]), "Придумайте PIN из 4–8 цифр"
                )
                u.pin_hash = make_password(d["pin"])
                u.save(update_fields=["pin_hash"])
            Member.objects.update_or_create(
                carrier=inv.carrier,
                user=u,
                role=inv.role,
                defaults=dict(active=True, editor=inv.detail.get("editor", False)),
            )
            e.carrier = inv.carrier
        inv.save()
        return {"role": inv.role, "carrier": inv.carrier_id}
    if path in ("invite", "companion"):
        c = None
        if path == "invite":
            c = Carrier.objects.get(pk=d["carrier"])
            require(
                member(u, c, "owner") and d["role"] in ("driver", "dispatch", "owner")
            )
            e.carrier = c
        inv = Invite.objects.create(
            **recipient(d["email"]),
            carrier=c,
            role=d["role"] if c else "companion",
            until=now() + timedelta(hours=24),
            detail=dict(owner=u.pk, editor=bool(d.get("editor")), issuedBy=e.key),
        )
        return {"token": inv.id}
    if path == "appeal":
        case = Case.objects.get(pk=d["id"], author=u)
        case.closed = False
        case.detail["appeal"] = d["text"]
        case.save()
        return
    if path == "complaint":
        if d.get("review"):
            s = Review.objects.get(pk=d["review"], visible=True).seat
        else:
            s = Seat.objects.get(pk=d["seatId"])
            require(u in [s.order.buyer, s.person] and s.order.code)
        issue(
            s.trip,
            u,
            "Жалоба на отзыв" if d.get("review") else "Отказ в посадке",
            reason=d["text"],
            seat=s.id,
        )
        return
    if path == "reviews":
        s = Seat.objects.get(pk=d["seatId"], person=u)
        require(s.state.get("exit"))
        check(not Review.objects.filter(seat=s).exists(), "Отзыв уже сохранён")
        check(
            len(d["ratings"]) == 6
            and all(0 <= n <= 5 for n in d["ratings"])
            and 1 <= d["score"] <= 5
        )
        Review.objects.create(
            seat=s,
            driver_id=s.state["actualDriver"],
            score=d["score"],
            detail=dict(text=d["text"], ratings=d["ratings"]),
        )
        e.carrier = s.trip.carrier
        return
    if parts[0] == "admin":
        require(u.admin)
        if "id" in d:
            e.info["record"] = d["id"]
        if op == "plan":
            check(
                type(d["price"]) is int
                and type(d["days"]) is int
                and 0 < d["price"] <= 2147483647
                and 0 <= d["days"] <= 36500
            )
            Plan.objects.create(price=d["price"], days=d["days"])
        elif op == "stop":
            from zoneinfo import ZoneInfo

            ZoneInfo(d["zone"])
            check(d["city"].strip() and d["address"].strip(), "Укажите город и адрес")
            lat, lon = map(float, d["coords"].split(","))
            check(-90 <= lat <= 90 and -180 <= lon <= 180, "Проверьте координаты")
            Directory.objects.create(
                detail={
                    k: d[k] for k in ["city", "address", "landmark", "coords", "zone"]
                }
            )
        elif op == "carrier":
            c = Carrier.objects.select_for_update().get(pk=d["id"])
            e.carrier = c
            check(
                d["state"] in ("active", "suspended", "rejected")
                and d["reason"].strip()
            )
            check(
                d.get("previous", c.state) == c.state,
                "Статус изменился. Проверьте карточку",
            )
            e.info["state"] = d["state"]
            c.state = d["state"]
            if c.state == "active" and c.config.get("owner"):
                Member.objects.get_or_create(
                    user_id=c.config["owner"], carrier=c, role="owner"
                )
            c.save()
        elif op == "inspect":
            check(d["reason"].strip())
            c = Carrier.objects.get(pk=d["id"])
            e.carrier = c
            return {"inspected": c.pk}
        elif op == "pay":
            bill = Invoice.objects.select_for_update().get(pk=d["id"], paid=None)
            c = Carrier.objects.select_for_update().get(pk=bill.carrier_id)
            check(
                not Trip.objects.filter(
                    carrier=c, end__gt=now(), slot__gt=bill.slots
                ).exists(),
                "Лимит ниже числа назначенных слотов",
            )
            c.slots = bill.slots
            c.until = max(c.until or now(), now()) + timedelta(days=30)
            c.save()
            bill.paid = now()
            bill.save()
            e.carrier = c
        elif op == "moderate":
            r = Review.objects.select_for_update().get(pk=d["id"])
            check(d["reason"].strip())
            check(type(d["visible"]) is bool)
            r.detail["moderated"] = True
            e.info["visible"] = d["visible"]
            r.visible = d["visible"]
            r.detail["replyVisible"] = bool(d["visible"] and r.detail.get("reply"))
            r.save()
        elif op == "resolve":
            resolve(u, d)
        else:
            require(False)
        return
    if parts[0] == "company":
        c = Carrier.objects.select_for_update().get(pk=d["carrier"])
        e.carrier = c
        owner = member(u, c, "owner")
        manager = owner or member(u, c, "dispatch")
        require(
            manager
            or op in ["vehicle", "publish", "revise", "pause"]
            and Member.objects.filter(
                user=u, active=True, carrier=c, editor=True
            ).exists()
        )
        if not manager:
            if op in ("publish", "revise"):
                require(d["spec"].get("driver") == u.pk)
            if op in ("revise", "pause"):
                require(
                    Pattern.objects.filter(
                        pk=d["id"], carrier=c, spec__driver=u.pk
                    ).exists()
                )
        if op == "vehicle":
            return {"id": vehicle(c, d["spec"]).id}
        if op == "publish":
            spec = d["spec"].copy()
            spec.pop("seed", None)
            spec.pop("edit", None)
            if spec.get("days"):
                validate_pattern(c, spec)
                p = Pattern.objects.create(carrier=c, spec=spec)
                generate(p)
                return {"id": p.pk, "count": p.trip_set.count()}
            return {"id": publish(c, spec, spec["from"]).id}
        if op in ("revise", "pause"):
            p = Pattern.objects.select_for_update().get(pk=d["id"], carrier=c)
            check(
                d.get("revision") == digest(p.spec),
                "Шаблон изменился. Откройте его заново или сохраните свою копию.",
                "STALE_PATTERN",
            )
        if op == "revise":
            spec = d["spec"].copy()
            spec.pop("seed", None)
            spec.pop("edit", None)
            validate_pattern(c, spec)
            p.spec = spec
            p.save()
            generate(p)
            return {"revision": digest(spec)}
        if op == "pause":
            check(type(d.get("paused")) is bool, "Обновите страницу расписания")
            if p.paused != d["paused"]:
                p.paused = d["paused"]
                p.save(update_fields=["paused"])
                if not p.paused:
                    validate_pattern(c, p.spec)
                    generate(p)
            return {"paused": p.paused}
        elif op == "reply":
            r = Review.objects.select_for_update(of=("self",)).get(
                pk=d["id"], seat__trip__carrier=c
            )
            check(d["text"].strip())
            r.detail.update(reply=d["text"], replyVisible=False, moderated=False)
            r.save()
        elif op == "resolve":
            resolve(u, d, c)
        elif op == "fallback":
            j = Job.objects.select_for_update().get(pk=d["id"], carrier=c)
            check(d["reason"].strip() and j.state in ("failed", "waiting"))
            j.state = "backup"
            j.receipt = "MANUAL-" + str(j.id)
            j.save()
            if (
                j.trip
                and not Job.objects.filter(
                    trip=j.trip, kind="ticket", state="failed"
                ).exists()
            ):
                t = Trip.objects.select_for_update().get(pk=j.trip.id)
                t.state["reportError"] = False
                bump(t)
        else:
            require(owner)
            if op == "editor":
                m = Member.objects.select_for_update().get(
                    pk=d["id"], carrier=c, active=True, role="driver"
                )
                check(type(d["editor"]) is bool)
                m.editor = d["editor"]
                m.save(update_fields=["editor"])
            elif op == "revoke":
                m = Member.objects.get(pk=d["id"], carrier=c)
                check(m.user != u)
                m.active = False
                m.save(update_fields=["active"])
                if m.role == "driver":
                    for trip in (
                        c.trip_set.select_for_update()
                        .filter(driver=m.user)
                        .exclude(state__phase="done")
                        .order_by("pk")
                    ):
                        from .shifts import finish

                        finish(trip, True)
                        trip.assignment += 1
                        trip.device = ""
                        trip.seen = None
                        trip.state.update(freeze=True, handover=trip.rev + 1)
                        trip.state.pop("seq", None)
                        expire(trip, all_holds=True)
                        issue(
                            trip, u, "Передача смены", reason="Отозван доступ водителя"
                        )
                        bump(trip)
            elif op == "invoice":
                check(type(d["slots"]) is int and 1 <= d["slots"] <= 100)
                total = Plan.objects.latest("id").price * d["slots"]
                check(total == d["total"], "Цена изменилась")
                Invoice.objects.create(carrier=c, price=total, slots=d["slots"])
            elif op == "settings":
                c.config.update(
                    {
                        k: d[k]
                        for k in ["sms", "ticket", "payments", "contact", "suspended"]
                        if k in d
                    }
                )
                c.save()
            else:
                require(False)
        return
    tid = (
        parts[1]
        if parts[0] == "trips"
        else Order.objects.get(pk=parts[1]).trip_id
        if len(parts) > 1 and parts[0] == "orders"
        else d["trip"]
    )
    t = lock_trip(tid)
    e.trip = t
    e.carrier = t.carrier
    if path in ("holds", "orders"):
        from .waitlist import distribute

        queued = sale_queue(t, u.id if path == "holds" else None)
        if path == "holds":
            if queued:
                distribute(t, u.id)
            return reserve(t, u, d, "web")
        result = finalize(t, u, d, False)
        if queued:
            distribute(t)
        return result
    expire(t)
    if parts[0] == "orders" and len(parts) > 1:
        require(t.seat_set.filter(pk=d["seatId"], order_id=parts[1]).exists())
    if parts[0] == "offers":
        require(str(d["seatId"]) == parts[1])
        check("rev" in d, "Обновите предложение", "VERSION_CONFLICT")
    if op == "ack":
        staff(u, t)
        require(
            t.driver == u
            and t.device
            and member(u, t.carrier, "driver")
            and t.device == d["device"]
            and t.assignment == d["assignment"]
        )
        check(t.rev == d["rev"], "Ведомость обновлена")
        t.state["received"] = t.rev
        t.save(update_fields=["state"])
        return
    if path == "waitlist":
        from .waitlist import request_change

        return request_change(t, u, d)
    if op in ("phone-orders", "blocks", "extend", "extra"):
        from .waitlist import distribute

        distribute(t)
    if op in ("phone-orders", "blocks"):
        return reserve(t, u, d, "phone" if op == "phone-orders" else "block")
    if op == "manifest-receipts":
        return finalize(t, u, d, True)
    if op in ("cancel", "extend", "attendance", "survey", "return-ticket"):
        return change(t, u, d, op)
    return dispatch(t, u, d, op)


def resolve(u, d, c=None):
    case = Case.objects.select_for_update().get(pk=d["id"])
    require(
        (u.admin and not c)
        or case.carrier == c
        and case.kind not in ("Жалоба на отзыв", "Отказ в посадке")
    )
    check(not case.closed, "Решение уже зафиксировано")
    check(d["reason"].strip())
    case.detail.update(
        resolution=d["reason"], by=u.id, confirmed=bool(d.get("confirmed"))
    )
    if case.kind == "Сверка" and case.trip_id and case.detail.get("seatId"):
        from .ledger import settle

        t = lock_trip(case.trip_id)
        s = Seat.objects.get(pk=case.detail["seatId"], trip=t)
        if s.state.get("online"):
            s.state.pop("dispute", None)
            if t.state.get("phase") == "done" and not s.state.get("board"):
                s.state["absent"] = True
            s.save()
            settle(t)
            bump(t)
    case.closed = True
    case.save()
