from uuid import uuid4

import pytest
from django.test import Client

from .common import Fault
from .models import Member
from .test_acceptance import act, book
from .test_acceptance import env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def login(u, pin="2718"):
    client = Client()
    challenge = client.post(
        "/api/v1/auth/challenges",
        {"phone": u.phone, "device": "test"},
        content_type="application/json",
    ).json()
    response = client.post(
        "/api/v1/auth/verify",
        {
            "id": challenge["id"],
            "code": challenge["demo"],
            "device": "test",
            "pin": pin,
        },
        content_type="application/json",
    ).json()
    return client, response


def post(client, t, op="settings", **body):
    return client.post(
        "/api/v1/work",
        dict(carrier=t.carrier_id, op=op, **body),
        content_type="application/json",
        HTTP_IDEMPOTENCY_KEY=str(uuid4()),
    )


def test_private_card_and_access(env):
    t, d, _m, _o, _r, u = env
    client, _ = login(d)
    card = f"/api/v1/driver-card?trip={t.id}"
    assert (
        post(
            client, t, name="Иван", telegram="demouser", ready=True, years=10
        ).status_code
        == 200
    )
    view = Client().get(card).json()
    assert view["name"] == "Иван" and not view["phone"] and not view["telegram"]
    assert post(client, t, name="Старая версия").status_code == 409
    assert post(client, t, revision=1, showPhone=True).status_code == 200
    assert Client().get(card).json()["phone"] == d.phone
    assert post(login(u)[0], t, name="Нет доступа").status_code == 403
    assert post(client, t, "photo", image="abcd").status_code == 409
    with pytest.raises(Fault):
        act(d, t, "company/vehicle", carrier=t.carrier_id, spec=t.spec["bus"])
    Member.objects.filter(user=d).update(active=False)
    assert post(client, t, revision=2).status_code == 403
    assert Client().get(card).status_code == 403


def test_change_pin(env):
    t, d, *_ = env
    a, _ = login(d)
    b, _ = login(d)
    assert post(a, t, "pin", old="0000", pin="4321").json().get("error")
    assert post(a, t, "pin", old="2718", pin="4321").status_code == 200
    assert not b.get("/api/v1/me").json()
    assert a.get("/api/v1/me").json()["id"] == d.pk
    assert login(d)[1].get("error")
    assert login(d, "4321")[1]["id"] == d.pk


def test_limits(env):
    t, d, _m, _o, _r, u = env
    t.spec["bus"]["limit"] = 1
    t.save()
    with pytest.raises(Fault, match=".*"):
        book(t, u, more=[{"seat": 8}])
    book(t, u)
    c, _ = login(d)
    url = f"/api/v1/work?carrier={t.carrier_id}"
    assert c.get(url).json()["alerts"][0]["kind"] == "confirmed"
    assert post(c, t, confirmed=False).status_code == 200
    assert not c.get(url).json()["alerts"]


def test_permissions_and_vehicle_versions(env):
    from .models import Vehicle
    from .schedule import publish

    t, d, _, o, other, _ = env
    m = Member.objects.get(user=d)
    act(o, t, "company/editor", id=m.pk, editor=True, carrier=t.carrier_id)
    with pytest.raises(Fault):
        act(d, t, "company/publish", carrier=t.carrier_id, spec={"driver": other.pk})
    spec = {
        **t.spec["bus"],
        "model": "Foo",
        "plate": "А123",
        "name": "Foo · А123",
        "count": 13,
    }
    t.vehicle.spec = spec
    t.vehicle.save()
    second = act(d, t, "company/vehicle", carrier=t.carrier_id, spec=spec)["id"]
    assert Vehicle.objects.filter(pk=second).exists()
    assert t.vehicle_id != second
    with pytest.raises(Fault, match="номером"):
        publish(
            t.carrier,
            {
                "driver": other.id,
                "vehicle": second,
                "stops": [
                    {"id": x["id"], "time": x["at"][11:16]} for x in t.spec["stops"]
                ],
                "fares": t.spec["fares"],
            },
            t.day,
        )
