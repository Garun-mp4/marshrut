from uuid import uuid4

import pytest
from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, transaction

from .models import Account, Carrier, Member
from .test_acceptance import act
from .test_acceptance import env as setup
from .test_workspace import login

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def register(client, key=None, **data):
    return client.post(
        "/api/v1/driver/register",
        data,
        content_type="application/json",
        HTTP_IDEMPOTENCY_KEY=key or str(uuid4()),
    )


def test_register_and_replay(env):
    t, *_, user = env
    client, _ = login(user)
    data = dict(
        name="Антон Тестов",
        years=4,
        pin="5309",
        admin=True,
        carrier=t.carrier_id,
        role="owner",
    )
    for invalid in [{"years": -1}, {"name": "  "}, {"pin": "23"}]:
        assert register(client, **(data | invalid)).status_code == 409
    key = str(uuid4())
    carrier = register(client, key, **data).json()["carrier"]
    assert carrier != t.carrier_id
    assert register(client, key, **data).json()["carrier"] == carrier
    assert register(client, **data).status_code == 409
    assert Carrier.objects.count() == 2
    m = Member.objects.get(user=user)
    assert m.editor and m.role == "driver" and m.carrier_id == carrier
    assert m.workspace == {"name": data["name"], "years": 4}
    assert client.get(f"/api/v1/company?id={t.carrier_id}").status_code == 403
    assert client.get(f"/api/v1/work?carrier={carrier}").json()["editor"]
    assert not client.get("/api/v1/me").json()["admin"]
    bus = {**t.spec["bus"], "name": "Мой автобус", "count": 13}
    vehicle = act(user, t, "company/vehicle", carrier=carrier, spec=bus)["id"]
    spec = {
        "vehicle": vehicle,
        "driver": user.pk,
        "from": str(t.day),
        "stops": [
            {"id": s["id"], "time": time}
            for s, time in zip(t.spec["stops"][:2], ["10:00", "16:10"], strict=True)
        ],
        "fares": {"0-1": 60000},
    }
    new_id = act(user, t, "company/publish", carrier=carrier, spec=spec)["id"]
    assert client.get("/api/v1/driver").json()[0]["id"] == new_id
    assert "error" in login(user)[1]
    assert login(user, "5309")[1]["id"] == user.id


def test_platform_exclusive(env):
    _, driver, _, owner, _, u = env
    u.admin = True
    u.pin_hash = make_password("87314129")
    u.save()
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.filter(pk=owner.pk).update(admin=True)
    assert "error" in login(u)[1]
    admin, _ = login(u, "87314129")
    assert admin.get("/api/v1/platform").status_code == 200
    for other in (driver, owner):
        client, _ = login(other)
        assert client.get("/api/v1/platform").status_code == 403
        assert (
            client.post(
                "/api/v1/admin/plan",
                {"days": 3, "price": 1},
                content_type="application/json",
                HTTP_IDEMPOTENCY_KEY=str(uuid4()),
            ).status_code
            == 403
        )


def test_history_and_company_filter(env):
    trip, driver, *_ = env
    client, _ = login(driver)
    url = "/api/v1/driver?carrier=" + str(trip.carrier_id)
    assert client.get(url).json()[0]["passengers"] == 0
    trip.state["phase"] = "done"
    trip.save()
    assert not client.get(url).json()
    assert client.get(url + "&history=1").json()[0]["id"] == trip.id
    assert not client.get("/api/v1/driver?carrier=0&history=1").json()
