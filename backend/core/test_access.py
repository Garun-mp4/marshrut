import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from email import message_from_bytes, policy
from pathlib import Path
from threading import Barrier

import pytest
from django.contrib.auth.hashers import check_password, make_password
from django.core import mail
from django.core.management import CommandError, call_command
from django.db import IntegrityError, connections, transaction
from django.test import Client

from .auth import context
from .letters import send
from .models import Account, AuthLimit, Event, MailAction, now
from .passwords import allowed
from .test_acceptance import env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)
EMAIL = "mail@example.test"
PASS = "Тропа8-$Снег"
REG = dict(email=EMAIL, name="Елена", password=PASS, repeat=PASS)


def post(client, op, **data):
    return client.post("/api/v1/auth/" + op, data, content_type="application/json")


def link():
    letter = mail.outbox[-1]
    url = next(line for line in letter.body.splitlines() if "/app/access#" in line)
    (html,) = letter.alternatives
    assert html.mimetype == "text/html"
    assert html.content.count("href=") == 1 and f'href="{url}"' in html.content
    assert "30 минут" in html.content.replace("\xa0", " ")
    assert "30 минут" in letter.body.replace("\xa0", " ")
    assert PASS not in html.content and PASS not in letter.body
    purpose, token = url.split("#")[1].split("/")
    return dict(purpose=purpose, token=token)


def ticket(response, purpose="register"):
    assert response.status_code == 200
    letter = mail.outbox[-1]
    html = letter.alternatives[0].content
    code = re.search(r"(?m)^([0-9]{6})$", letter.body)[1]
    assert "href=" not in html
    assert re.sub("<[^>]*>", "", html).count(code) == 1
    assert "Никому не сообщайте код" in html
    assert html.count("Код действует") == 1
    assert len(letter.attachments) == 3
    for image in letter.attachments:
        assert image.get_content_disposition() == "inline"
        assert f'src="cid:{image["Content-ID"][1:-1]}"' in html
    assert "10 минут" in html.replace("\xa0", " ")
    token = response.json()["token"]
    assert token not in html + letter.body and PASS not in html + letter.body
    return {"token": token, "purpose": purpose, "code": code}


def register(c):
    return post(c, "confirm", **ticket(post(c, "register", **REG))).json()["id"]


def race(func):
    gate = Barrier(2)

    def run(_):
        try:
            gate.wait(5)
            return func(Client()).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(2) as pool:
        return sorted(pool.map(run, range(2)))


def test_password_vectors():
    for value, expected in json.loads(
        Path(__file__).with_name("password_cases.json").read_text(encoding="utf8")
    ):
        assert allowed(value) == expected


def test_notice_mime_and_escaping(settings):
    settings.DEFAULT_FROM_EMAIL = "MARSHRUT <sender@example.test>"
    send(EMAIL, "Проверка", "Сообщение <тест> & текст")
    raw = mail.outbox[-1].message().as_bytes()
    message = message_from_bytes(raw, policy=policy.default)
    assert message.get_content_type() == "multipart/related"
    assert re.fullmatch(r"<[0-9a-f]{32}@example\.test>", message["Message-ID"])
    versions, image = message.iter_parts()
    assert versions.get_content_type() == "multipart/alternative"
    assert message.get_param("type") == versions.get_content_type()
    assert image["Content-ID"].endswith("@example.test>")
    text, html = versions.iter_parts()
    assert text.get_content_type() == "text/plain"
    assert "Сообщение <тест> & текст" in text.get_content()
    assert html.get_content_type() == "text/html"
    markup = html.get_content()
    assert "Сообщение &lt;тест&gt; &amp; текст" in markup
    assert "href=" not in markup and "Одноразовая" not in markup
    assert image.get_content_disposition() == "inline"
    assert image.get_content_type() == "image/png"
    assert image.get_content().startswith(b"\x89PNG")
    assert f'src="cid:{image["Content-ID"][1:-1]}"' in markup


def test_register_race_and_activation():
    data = REG | dict(
        email=" Mail@Example.test ", admin=True, role="driver", phone="70000000003"
    )
    replies = []

    def start(c):
        reply = post(c, "register", **data)
        if reply.status_code == 200:
            replies.append(reply)
        return reply

    assert race(start) == [200, 429]
    entry = ticket(replies[0])
    assert post(Client(), "confirm", **(entry | {"code": "abc"})).status_code == 409
    assert not Account.objects.exists()
    assert (
        post(
            Client(),
            "confirm",
            purpose="reset",
            token=entry["token"],
            password=PASS,
            repeat=PASS,
        ).status_code
        == 409
    )
    assert entry["token"] not in str(list(MailAction.objects.values()))
    assert race(lambda c: post(c, "confirm", **entry)) == [200, 409]
    user = Account.objects.get()
    assert (
        user.email == EMAIL
        and not user.admin
        and not user.phone
        and not user.member_set.exists()
    )
    assert user.password.startswith("argon2$argon2id$") and not Event.objects.exists()
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.create(email=EMAIL.upper())
    Account.objects.create(email="second@example.test")
    AuthLimit.objects.all().delete()
    assert post(Client(), "register", **REG).json()["retryAfter"] == 60
    assert MailAction.objects.get().context == {"_notice": True}


def test_recovery_and_epoch():
    a, b = Client(), Client()
    uid = register(a)
    assert post(b, "login", email=EMAIL.upper(), password=PASS).json() == {"id": uid}
    sid = a.session.session_key
    assert post(a, "sessions").status_code == 200
    assert a.session.session_key != sid and a.get("/api/v1/me").json()["id"] == uid
    assert b.get("/api/v1/me").json() == {}
    unknown = post(b, "forgot", email="missing@example.test")
    known = post(b, "forgot", email=EMAIL)
    assert (
        known.status_code == unknown.status_code == 200
        and known.json().keys() == unknown.json().keys()
    )
    old = ticket(known, "reset")
    wrong = "000000" if old["code"] != "000000" else "111111"

    def reject(response):
        return post(
            b, "confirm", purpose="reset", token=response.json()["token"], code=wrong
        ).json()

    assert reject(unknown) == reject(known)
    AuthLimit.objects.all().delete()
    retry = post(
        b,
        "resend",
        email="missing@example.test",
        purpose="reset",
        token=unknown.json()["token"],
    )
    assert retry.status_code == 200 and reject(retry) == reject(known)
    AuthLimit.objects.all().delete()
    challenge = ticket(post(b, "forgot", email=EMAIL), "reset")
    grant = post(b, "confirm", **challenge).json()["resetToken"]
    assert post(b, "confirm", **challenge).status_code == 409
    request = {"token": grant, "purpose": "reset"}
    assert post(b, "confirm", **old).json()["code"] == "EXPIRED"
    assert post(b, "confirm", **request, password=PASS, repeat="").status_code == 409
    new = "Молния32$_Блок"
    assert race(lambda c: post(c, "confirm", **request, password=new, repeat=new)) == [
        200,
        409,
    ]
    assert a.get("/api/v1/me").json() == {}
    assert post(b, "login", email=EMAIL, password=PASS).status_code == 401
    assert post(b, "login", email=EMAIL, password=new).status_code == 200


def test_email_change_and_revocation():
    a, b = Client(), Client()
    uid = register(a)
    post(b, "login", email=EMAIL, password=PASS)
    other = "other@example.test"
    response = post(a, "email", email=other, current=PASS)
    assert Account.objects.get().email == EMAIL
    request = ticket(response, "email")
    assert post(Client(), "confirm", **request).status_code == 403
    assert post(a, "confirm", **request).json()["id"] == uid
    assert mail.outbox[-1].to == [EMAIL]
    assert Account.objects.get().email == other
    assert b.get("/api/v1/me").json() == {}
    assert (
        post(a, "password", current="wrong", password=PASS, repeat=PASS).status_code
        == 409
    )
    assert post(a, "logout").status_code == 200
    assert not a.get("/api/v1/me").json()


def test_delivery_and_expiry(monkeypatch):
    c = Client()
    with monkeypatch.context() as m:
        m.setattr(mail.EmailMultiAlternatives, "send", lambda self: 0)
        assert post(c, "register", **REG).status_code == 503
    assert not MailAction.objects.exists()
    AuthLimit.objects.all().delete()
    old = ticket(post(c, "register", **REG))
    data = {"email": EMAIL, "purpose": "register", "token": old["token"]}
    assert post(c, "resend", **data).status_code == 429
    AuthLimit.objects.all().delete()
    new = ticket(post(c, "resend", **data))
    assert old != new
    assert post(c, "confirm", **old, password=PASS).json()["code"] == "EXPIRED"
    MailAction.objects.update(expires=now() - timedelta(seconds=1))
    assert post(c, "confirm", **new, password=PASS).json()["code"] == "EXPIRED"


def test_code_limit_and_leading_zero(monkeypatch):
    monkeypatch.setattr("core.auth.secrets.randbelow", lambda n: 42)
    c = Client()
    entry = ticket(post(c, "register", **REG))
    assert entry["code"] == "000042"
    assert "000042" not in str(MailAction.objects.get().context)
    assert (
        now() + timedelta(minutes=9)
        < MailAction.objects.get().expires
        <= now() + timedelta(minutes=10)
    )
    for _ in range(5):
        assert (
            post(Client(), "confirm", **(entry | {"code": "000043"})).status_code == 409
        )
    assert post(c, "confirm", **entry).status_code == 429
    assert not Account.objects.exists()


def test_admin_enrolment(monkeypatch):
    monkeypatch.setenv("MR_ADMIN_EMAIL", EMAIL)
    call_command("access", init_admin=True)
    first = link()
    call_command("access", init_admin=True)
    assert len(mail.outbox) == 1
    assert (
        post(Client(), "confirm", **first, password=PASS, repeat=PASS).status_code
        == 200
    )
    call_command("access", init_admin=True)
    user = Account.objects.get(admin=True)
    assert check_password(PASS, user.password)
    assert user.email == EMAIL
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.create(admin=True)
    legacy = Account.objects.create(phone="71111111111")
    monkeypatch.setattr("builtins.input", lambda _: "")
    with pytest.raises(CommandError):
        call_command("access", legacy=legacy.pk)
    answers = iter(["MR-0019", str(legacy.pk), "legacy@example.test"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    call_command("access", legacy=legacy.pk)
    assert (
        post(Client(), "confirm", **link(), password=PASS, repeat=PASS).status_code
        == 200
    )
    legacy.refresh_from_db()
    assert legacy.email == "legacy@example.test" and legacy.phone == "71111111111"


def test_context_and_old_password():
    assert context({"path": "//external.example"}) == {}
    for path in [
        "/app/admin",
        "/app/orders/../admin",
        "/app/trip/1?x",
        "/app/profile#x",
    ]:
        assert context({"path": path}) == {}
    assert context(
        {
            "path": "/app/trip/9",
            "pair": "0-1",
            "items": [{"seat": 9, "name": "private"}],
            "admin": True,
        }
    ) == {"path": "/app/trip/9", "pair": "0-1", "items": [{"seat": 9}]}
    user = Account.objects.create(
        email=EMAIL, verified_at=now(), password=make_password("short")
    )
    assert (
        post(Client(), "login", email=EMAIL, password="short").json()["id"] == user.pk
    )


def test_verified_invitation_and_replay(env):
    from .test_acceptance import act

    trip, driver, _, owner, _, guest = env
    args = dict(email=guest.email.upper(), carrier=trip.carrier_id, role="driver")
    invite = act(owner, trip, "invite", key="retry", **args)
    assert act(owner, trip, "invite", key="retry", **args) == invite
    assert invite["token"] not in str(list(Event.objects.values()))
    guest.email = "different@example.test"
    guest.save()
    driver.email = args["email"].lower()
    driver.save()
    from .auth import invitations

    assert not invitations(driver).exists()
    assert invitations(guest).get().pk == invite["token"]
    guest.verified_at = None
    assert not invitations(guest).exists()
