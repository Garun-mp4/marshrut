"""Email credentials are independent of transport contacts and staff PINs."""

import re
import secrets
from datetime import timedelta
from urllib.parse import urlsplit

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.middleware.csrf import rotate_token
from django.utils.crypto import salted_hmac

from .common import Fault, check, digest, phone, read, require, seal
from .letters import ACTIONS, CODE_MINUTES, LINK_MINUTES, send
from .models import Account, AuthLimit, Invite, MailAction, now
from .passwords import new_hash

EXPIRED = "Срок подтверждения истёк или запрос заменён. Начните заново."


BAD_CODE = "Код не подошёл. Проверьте последнее письмо."
NOTICES = {
    "reset": (
        "Запрос доступа",
        "К этой почте ещё не привязан активный аккаунт. Если вы хотите пользоваться MARSHRUT, зарегистрируйтесь на сайте.",
    ),
    "register": (
        "Запрос регистрации",
        "Эта почта уже подтверждена. Войдите в MARSHRUT или восстановите пароль.",
    ),
    "email": (
        "Запрос смены почты",
        "Адрес уже используется. Если вы не делали запрос, ничего менять не нужно.",
    ),
}


def code_digest(token, code):
    return salted_hmac("mail-code", token + code, algorithm="sha256").hexdigest()


def address(value):
    check(isinstance(value, str) and len(value) <= 320, "Проверьте почту")
    value = value.strip().lower()
    try:
        validate_email(value)
    except ValidationError:
        raise Fault("Проверьте адрес почты", "EMAIL", 400)
    check(len(value) <= 254 and value.isascii(), "Используйте латиницу в адресе почты")
    return value


def recipient(value):
    email = address(value)
    # A later owner of this mailbox must not inherit an existing user's invite.
    user = Account.objects.filter(email=email, verified_at__isnull=False).first()
    return dict(email=email, recipient=user)


def invitations(user):
    if not user.email or not user.verified_at:
        return Invite.objects.none()
    return Invite.objects.filter(
        Q(recipient=user) | Q(recipient=None, email=user.email)
    )


@transaction.atomic
def throttle(subject, count, seconds=600):
    # A separate committed transaction also counts rejected requests.
    moment = now()
    row, _ = AuthLimit.objects.select_for_update().get_or_create(
        bucket=digest(subject), defaults={"until": moment + timedelta(seconds=seconds)}
    )
    if row.until <= moment:
        row.hits = 0
        row.until = moment + timedelta(seconds=seconds)
    if row.hits >= count:
        wait = int((row.until - moment).total_seconds()) + 1
        raise Fault(f"Слишком много попыток. Повторите через {wait} с.", "RATE", 429)
    row.hits += 1
    row.save()


@transaction.atomic
def issue(purpose, email, user=None, *, notice=False, **data):
    url = urlsplit(settings.MR_SITE_URL)
    if url.scheme != "https" and (
        settings.SESSION_COOKIE_SECURE
        or url.scheme != "http"
        or url.hostname not in ("localhost", "127.0.0.1", "::1")
    ):
        raise ImproperlyConfigured(
            "Для почтовых ссылок нужен HTTPS или локальный адрес"
        )
    raw = secrets.token_urlsafe(32)
    activation = purpose == "activate"
    # A notice has the same request lifetime and retry behaviour but no valid code.
    if notice:
        data["context"] = {"_notice": True}
    elif not activation:
        code = f"{secrets.randbelow(1000000):06d}"
        data["context"] = {**data.get("context", {}), "_code": code_digest(raw, code)}
    scope = (
        digest([purpose, user.pk if user else email, "notice"])
        if notice
        else digest([purpose, user.pk if user else email])
    )
    MailAction.objects.update_or_create(
        scope=scope,
        defaults=dict(
            purpose=purpose,
            email=email,
            account=user,
            epoch=user.epoch if user else 0,
            fingerprint=digest(raw),
            expires=now()
            + timedelta(minutes=LINK_MINUTES if activation else CODE_MINUTES),
            **data,
        ),
    )
    title, message, button = ACTIONS[purpose]
    if activation:
        link = f"{settings.MR_SITE_URL}/app/access#{purpose}/{raw}"
        send(email, title, message, button=button, link=link)
        return
    if notice:
        send(email, *NOTICES[purpose])
    else:
        send(email, title, message, code=code)
    return {"retryAfter": 60, "token": raw}


def context(data):
    # Only inert public search/seat data or an internal resource identifier.
    if not isinstance(data, dict):
        return {}
    path = data.get("path", "")
    if not re.fullmatch(
        r"/app/(profile|orders(?:/[a-f0-9]{1,64})?|business|become-driver|invite|trip/[0-9]{1,16})",
        path,
    ):
        return {}
    result = {"path": path}
    if path.startswith("/app/trip/") and re.fullmatch(
        r"\d{1,3}-\d{1,3}", data.get("pair", "")
    ):
        result["pair"] = data["pair"]
        result["items"] = [
            {
                k: v
                for k, v in seat.items()
                if k in ("seat", "bags", "large", "hand")
                and (
                    type(v) is int and 0 <= v <= 999 or k == "hand" and type(v) is bool
                )
            }
            for seat in data.get("items", [])[:80]
            if type(seat.get("seat")) is int and 0 < seat["seat"] <= 999
        ]
        if re.fullmatch("[a-f0-9]{32}", data.get("linked") or ""):
            result["linked"] = data["linked"]
        for key in ("total", "count"):
            if type(data.get(key)) is int and 0 < data[key] < 10**10:
                result[key] = data[key]
    if path == "/app/invite" and re.fullmatch("[0-9a-f]{32}", data.get("invite", "")):
        result["invitation"] = seal(data["invite"])
    return result


def establish(request, user):
    request.session.flush()
    rotate_token(request)
    request.session.update(
        dict(
            uid=user.pk,
            epoch=user.epoch,
            agent=request.META.get("HTTP_USER_AGENT", "")[:160],
            since=now().isoformat(),
        )
    )
    return {"id": user.pk}


def verify(password, user):
    check(isinstance(password, str) and 0 < len(password) <= 4096)
    if not user or not user.password or not user.verified_at:
        make_password(password)
        return False
    return check_password(password, user.password)


@transaction.atomic
def request_mail(op, email, d):
    if op == "register":
        name = " ".join(d["name"].split())
        check(1 <= len(name) <= 70 and any(c.isalpha() for c in name), "Укажите имя")
        password = new_hash(d)
    user = Account.objects.filter(email=email, verified_at__isnull=False).first()
    if op == "forgot":
        return issue(
            "reset", email, user, notice=not user, context=context(d.get("context"))
        )
    if user:
        return issue("register", email, notice=True)
    return issue(
        "register",
        email,
        name=name,
        password=password,
        context=context(d.get("context")),
    )


@transaction.atomic
def resend(r, d, email):
    purpose = d["purpose"]
    action = (
        MailAction.objects.select_for_update()
        .filter(
            fingerprint=digest(d["token"]),
            email=email,
            purpose=purpose,
            expires__gt=now(),
        )
        .first()
    )
    check(
        action and ("_code" in action.context or action.context.get("_notice")),
        EXPIRED,
        "EXPIRED",
    )
    user = action.account
    if user:
        check(user.epoch == action.epoch, EXPIRED, "EXPIRED")
    if purpose == "email":
        require(
            r.session.get("uid") == user.pk and r.session.get("epoch") == user.epoch
        )
    return issue(
        purpose,
        email,
        user,
        notice=action.context.get("_notice", False),
        name=action.name,
        password=action.password,
        context=action.context,
    )


@transaction.atomic
def consume(r, d):
    purpose = d["purpose"]
    check(isinstance(purpose, str) and purpose in ACTIONS, EXPIRED, "EXPIRED")
    match = MailAction.objects.filter(fingerprint=digest(d["token"]), purpose=purpose)
    # Account before MailAction, same lock order as change(). Re-read the
    # fingerprint after waiting in case another request replaced the link.
    if purpose != "register":
        uid = match.values_list("account_id", flat=True).first()
        user = Account.objects.select_for_update().filter(pk=uid).first()
    action = match.select_for_update().filter(expires__gt=now()).first()
    check(action, EXPIRED, "EXPIRED")
    check(not action.context.get("_notice"), BAD_CODE, "CODE")
    if purpose != "register":
        check(
            user and user.epoch == action.epoch and user.pk == action.account_id,
            EXPIRED,
            "EXPIRED",
        )
    expected = action.context.pop("_code", None)
    if expected:
        code = d.get("code")
        check(
            isinstance(code, str)
            and re.fullmatch(r"[0-9]{6}", code)
            and secrets.compare_digest(expected, code_digest(d["token"], code)),
            BAD_CODE,
            "CODE",
        )
        if purpose == "reset":
            # Exchange the code for a one-use password change grant, never a session.
            grant = secrets.token_urlsafe(32)
            action.fingerprint = digest(grant)
            action.context["_verified"] = True
            action.expires = now() + timedelta(minutes=CODE_MINUTES)
            action.save()
            return {"resetToken": grant}
    else:
        check(
            purpose == "activate"
            or (purpose == "reset" and action.context.pop("_verified", False)),
            EXPIRED,
            "EXPIRED",
        )
    if purpose == "register":
        user = Account.objects.create(
            email=action.email,
            verified_at=now(),
            password=action.password,
            name=action.name,
        )
    else:
        if purpose == "email":
            require(
                r.session.get("uid") == user.pk and r.session.get("epoch") == user.epoch
            )
            check(
                not Account.objects.filter(email=action.email).exists(),
                EXPIRED,
                "EXPIRED",
            )
            send(
                user.email,
                "Смена почты",
                "Вы подтвердили смену почты. Если это были не вы, сразу обратитесь в поддержку.",
            )
        else:
            check(
                purpose == "activate"
                and not user.email
                or purpose == "reset"
                and user.email == action.email,
                EXPIRED,
            )
            user.password = new_hash(d)
        user.email = action.email
        user.verified_at = now()
        user.epoch += 1
        user.save()
    action.delete()
    Invite.objects.filter(email=user.email, recipient=None, used=None).update(
        recipient=user
    )
    if "invitation" in action.context:
        action.context["invite"] = read(action.context.pop("invitation"))
    result = {"context": action.context}
    if purpose in ("register", "email"):
        result.update(establish(r, user))
    else:
        r.session.flush()
        rotate_token(r)
    return result


@transaction.atomic
def change(r, op, d):
    user = (
        Account.objects.select_for_update()
        .filter(pk=r.session.get("uid"), epoch=r.session.get("epoch"))
        .first()
    )
    require(user)
    if op != "sessions":
        check(verify(d["current"], user), "Проверьте текущий пароль")
    if op == "contact":
        user.contact = seal(dict(phone=phone(d["phone"]) if d["phone"] else ""))
        user.save(update_fields=["contact"])
        return {}
    if op == "email":
        MailAction.objects.filter(account=user, purpose="email").delete()
        email = address(d["email"])
        check(email != user.email, "Укажите другой адрес")
        return issue(
            "email", email, user, notice=Account.objects.filter(email=email).exists()
        )
    if op == "password":
        user.password = new_hash(d)
    else:
        check(op == "sessions")
    user.epoch += 1
    user.save(update_fields=["password", "epoch"])
    return establish(r, user)


def auth(r, path, d):
    op = path.split("/")[1]
    check(isinstance(d, dict))
    if op == "logout":
        r.session.flush()
        rotate_token(r)
        return {}
    ip = r.META.get("REMOTE_ADDR", "")
    throttle(["ip", ip, op], 180 if op == "login" else 75)
    if op in ("login", "register", "forgot", "resend"):
        email = address(d["email"])
        if op == "login":
            throttle(["login", email], 20)
            user = Account.objects.filter(email=email).first()
            if not verify(d["password"], user):
                raise Fault(
                    "Проверьте почту и пароль или подтвердите адрес из письма.",
                    "LOGIN",
                    401,
                )
            return establish(r, user)
        if op == "resend":
            purpose = d["purpose"]
            check(purpose in ("register", "reset", "email"))
            bucket = (
                ["target", email] if purpose == "email" else ["mail", purpose, email]
            )
            throttle(bucket, 1, 60)
            return resend(r, d, email)
        throttle(["mail", "reset" if op == "forgot" else "register", email], 1, 60)
        return request_mail(op, email, d)
    if op == "confirm":
        token = d.get("token")
        check(
            isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9_-]{43}", token),
            EXPIRED,
            "EXPIRED",
        )
        # Count before consume() so failed attempts survive transaction rollback.
        try:
            throttle(["confirmation", digest(token)], 5, CODE_MINUTES * 60)
        except Fault:
            if d.get("code") is not None:
                raise Fault(
                    "Попытки закончились. Запросите новый код.", "ATTEMPTS", 429
                ) from None
            raise
        try:
            return consume(r, d)
        except IntegrityError:
            raise Fault(EXPIRED, "EXPIRED", 409) from None
    require(r.session.get("uid"))
    throttle(["account", r.session["uid"], op], 10)
    if op == "email":
        throttle(["target", address(d["email"])], 1, 60)
        throttle(["mail", "email", r.session["uid"]], 1, 60)
    return change(r, op, d)
