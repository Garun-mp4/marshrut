from datetime import timedelta

import pytest

from .common import Fault
from .models import Member, Pattern
from .public import query
from .schedule import generate
from .test_acceptance import act, race
from .test_acceptance import env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def schedule(t, start=2, end=3):
    return {
        "driver": t.driver_id,
        "vehicle": t.vehicle_id,
        "from": str(t.day + timedelta(days=start)),
        "to": str(t.day + timedelta(days=end)),
        "days": list(range(7)),
        "stops": [
            {"id": t.spec["stops"][i]["id"], "time": time}
            for i, time in [(0, "10:00"), (1, "16:10")]
        ],
        "fares": {"0-1": 55000},
    }


def test_two_editors_pause_and_revise(env):
    t, driver, manager, *_ = env
    Member.objects.filter(user=driver).update(editor=True)
    carrier = t.carrier_id
    spec = schedule(t)
    result = act(driver, t, "company/publish", carrier=carrier, spec=spec)
    assert result["count"] == 2
    p = Pattern.objects.get(pk=result["id"])
    snapshot = query("company", {"id": carrier}, driver)["patterns"][0]
    fields = {"carrier": carrier, "id": p.id, "revision": snapshot["revision"]}
    outcomes = race(
        2,
        lambda i: act((driver, manager)[i], t, "company/pause", paused=True, **fields),
    )
    assert all(x == {"paused": True} for x, _ in outcomes)
    p.refresh_from_db()
    assert p.paused
    new = schedule(t, 2, 4)
    new["fares"] = {"0-1": 80000}
    revision = act(manager, t, "company/revise", spec=new, **fields)["revision"]
    assert p.trip_set.count() == 2
    for op, body in [("revise", {"spec": spec}), ("pause", {"paused": False})]:
        with pytest.raises(Fault) as ex:
            act(driver, t, "company/" + op, **fields, **body)
        assert ex.value.body["code"] == "STALE_PATTERN"
    fields["revision"] = revision
    act(driver, t, "company/pause", paused=False, **fields)
    assert list(p.trip_set.order_by("day").values_list("spec__fares", flat=True)) == [
        spec["fares"],
        spec["fares"],
        new["fares"],
    ]


def test_worker_rechecks_template_and_continues_after_conflict(env):
    t, *_ = env
    p = Pattern.objects.create(carrier=t.carrier, spec=schedule(t, 0, 1))
    Pattern.objects.filter(pk=p.pk).update(paused=True)
    generate(p, background=True)
    assert not p.trip_set.exists()
    Pattern.objects.filter(pk=p.pk).update(paused=False, spec=schedule(t, 4, 5))
    generate(p, background=True)
    assert not p.trip_set.exists()
    Pattern.objects.filter(pk=p.pk).update(spec=p.spec)
    with pytest.raises(Fault):
        generate(p, background=True)
    assert p.trip_set.get().day == t.day + timedelta(days=1)


def test_invalid_deferred_template_and_no_dates(env):
    t, _, manager, *_ = env
    spec = schedule(t, 45, 45)
    for bad in [{"days": [7]}, {"except": [spec["from"]]}, {"fares": {"0-1": 0}}]:
        with pytest.raises(Fault):
            act(
                manager,
                t,
                "company/publish",
                carrier=t.carrier_id,
                spec={**spec, **bad},
            )
    assert not Pattern.objects.exists()
    assert (
        act(manager, t, "company/publish", carrier=t.carrier_id, spec=spec)["count"]
        == 0
    )
