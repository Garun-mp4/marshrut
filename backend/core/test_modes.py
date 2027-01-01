from uuid import uuid4

import pytest
from django.contrib.auth.hashers import make_password
from django.db import IntegrityError, transaction

from .models import Account, Carrier, Case, Event, Member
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
    assert login(user)[1]["id"] == user.id


def test_platform_exclusive(env):
    _, driver, _, owner, _, u = env
    u.admin = True
    u.pin_hash = make_password("87314129")
    u.save()
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.filter(pk=owner.pk).update(admin=True)
    admin, _ = login(u)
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


def test_platform_case_and_journal(env):
    trip, _, _, _, _, admin = env
    admin.admin = True
    admin.pin_hash = make_password("87314129")
    admin.save()
    client, _ = login(admin)
    case = Case.objects.create(
        carrier=trip.carrier, trip=trip, author=admin, kind="Спорная отметка"
    )
    Event.objects.bulk_create([Event(kind="expired") for _ in range(85)])
    url = "/api/v1/platform"
    data = client.get(url).json()
    assert len(data["events"]) == 80
    assert data["openCaseCount"] == 1

    def post(path, **body):
        return client.post(
            "/api/v1/admin/" + path,
            body,
            content_type="application/json",
            HTTP_IDEMPOTENCY_KEY=str(uuid4()),
        )

    assert post("resolve", id=case.pk, reason="  ").status_code == 409
    assert post("resolve", id=case.pk, reason="Проверено").status_code == 200
    assert post("resolve", id=case.pk, reason="Повторно").status_code == 409
    data = client.get(url + "?limit=160").json()
    assert data["openCaseCount"] == 0
    assert data["cases"][0]["detail"]["resolution"] == "Проверено"
    assert len(data["events"]) == data["eventCount"] > 80
    event = data["events"][0]
    assert event["actor__name"] == admin.name
    assert event["info"]["record"] == case.pk
    assert event["info"]["reason"] == "Проверено"

    assert post("plan", price=0, days=14).status_code == 409
    cat = data["catalogue"]
    doc = cat["published"]
    doc["plans"][0]["extra"] = 150050
    doc["trial"]["days"] = 0
    draft = post("plan", action="save", document=doc, revision=cat["revision"])
    assert draft.status_code == 200
    assert (
        post("plan", action="publish", revision=draft.json()["revision"]).status_code
        == 200
    )
    stop = dict(city="Кизляр", address="Площадь", landmark="", zone="Europe/Moscow")
    assert post("stop", **stop, coords="91,45").status_code == 409
    assert post("stop", **stop, coords="43.845,46.714").status_code == 200
    data = client.get(url).json()
    assert (
        data["plans"][0]["extra"] == 150050
        and data["catalogue"]["published"]["trial"]["days"] == 0
    )
    assert any(x["detail"]["address"] == "Площадь" for x in data["stops"])


def test_join_preview_and_applications(env):
    trip, _, _, owner, _, passenger = env
    client, _ = login(passenger)
    other, _ = login(owner)
    invite = act(
        owner,
        trip,
        "invite",
        email=passenger.email,
        carrier=trip.carrier_id,
        role="driver",
    )

    def preview(user):
        return user.post(
            "/api/v1/invite-preview", invite, content_type="application/json"
        )

    assert preview(other).status_code == 403
    assert preview(client).json()["role"] == "driver"
    assert preview(client).json()["company"] == trip.carrier.name
    assert not passenger.has_staff_pin
    act(passenger, trip, "accept", pin="7421", **invite)
    assert preview(client).status_code == 409
    assert login(passenger)[1]["id"] == passenger.pk
    result = act(passenger, trip, "apply", name=" Компания ", details="Маршрут")
    url = "/api/v1/applications"
    assert client.get(url).json() == [
        {"name": "Компания", "state": "pending", "id": result["id"]}
    ]
    assert other.get(url).json() == []
