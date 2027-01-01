from copy import deepcopy
from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils.timezone import now

from .billing import quote
from .catalogue import catalogue
from .common import Fault
from .models import Invoice, Event, Pattern, Resource
from .public import query
from .subscriptions import tick, features, access, window_limit
from .test_acceptance import act, env as setup

env = setup
pytestmark = pytest.mark.django_db(transaction=True)


def publish(admin, t, doc):
    rev = catalogue().revision
    act(admin, t, "admin/plan", revision=rev, action="save", document=doc)
    return act(admin, t, "admin/plan", revision=rev + 1, action="publish")


@pytest.fixture
def shop(env):
    t, driver, dispatcher, owner, _, admin = env
    admin.admin = True
    admin.save()
    c = t.carrier
    c.billing = {"kind": "ready"}
    c.save()
    doc = catalogue().published
    original = doc["plans"][0]
    doc["plans"] += [
        dict(
            original,
            id="business",
            name="Бизнес",
            base=490000,
            extra=99000,
            included=5,
            limit=10,
            level=2,
            features=["schedule", "stats"],
        ),
        dict(original, id="max", name="Максимум", level=3, extra=300000),
    ]
    doc["featured"] = "business"
    doc["trial"].update(plan="business", slots=2)
    publish(admin, t, doc)
    return t, c, dispatcher, owner, admin


def order(shop, plan="original", slots=1, **opts):
    t, c, _, owner, admin = shop
    c.refresh_from_db()
    data = dict(
        carrier=c.pk,
        plan=plan,
        slots=slots,
        revision=c.billing_revision,
        generation=catalogue().generation,
        **opts,
    )
    q = quote(owner, data)
    result = act(owner, t, "company/invoice", token=q["token"], **data)
    bill = Invoice.objects.get(pk=result["invoice"])
    if not bill.paid:
        act(admin, t, "admin/pay", id=bill.pk)
    c.refresh_from_db()
    return bill


def start(shop):
    t, c, _, owner, _ = shop
    act(
        owner,
        t,
        "company/trial",
        carrier=c.pk,
        revision=0,
        generation=catalogue().generation,
    )
    c.refresh_from_db()


@pytest.mark.parametrize("when", ["later", "now"])
def test_trial_and_first_payment(shop, when):
    t, c, dispatcher, owner, admin = shop
    assert not access(c)
    start(shop)
    assert c.slots == 2 and c.until - c.trial == timedelta(days=60)
    with pytest.raises(Fault):
        start(shop)
    with pytest.raises(Fault):
        act(
            owner,
            t,
            "invite",
            carrier=c.pk,
            role="dispatch",
            email="staff@example.test",
        )
    with pytest.raises(Fault):
        act(dispatcher, t, "company/trial", carrier=c.pk)
    end = c.until
    bill = order(shop, "business", 4, when=when)
    assert bill.price == 490000 and bill.slots == 5
    if when == "now":
        assert c.slots == 5 and c.until < end and c.billing["kind"] == "paid"
    else:
        assert c.slots == 2 and c.until == end and c.billing["next"]["slots"] == 5
        c.billing["next"]["start"] = (now() - timedelta(seconds=1)).isoformat()
        c.until = now() - timedelta(seconds=1)
        c.save()
        tick()
        tick()
        c.refresh_from_db()
        assert c.slots == 5 and c.billing["kind"] == "paid"
        assert Event.objects.filter(kind="subscription/transition").count() == 1
    assert "schedule" in features(c)
    data = query("company", {"id": c.id}, dispatcher)
    assert "subscription" not in data and not data["invoices"] and "stats" not in data
    assert not any(e["kind"] == "admin/pay" for e in data["events"])


def test_balance_once_and_future_limits(shop):
    t, c, _, owner, admin = shop
    order(shop, slots=7)
    c.until = now() + timedelta(days=15)
    c.save()
    prev = c.until
    b = order(shop, "business", 7)
    assert c.balance == 181000 and c.until == prev and b.paid
    with pytest.raises(Fault):
        act(admin, t, "admin/pay", id=b.pk)
    b = order(shop, "business", 7)
    assert b.price == 507000 and not c.balance and c.billing["next"]["slots"] == 7
    order(shop, "business", 9)
    assert c.slots == 9 and c.billing["next"]["slots"] == 7
    assert (
        window_limit(c, prev - timedelta(minutes=1), prev + timedelta(minutes=1)) == 7
    )


def test_proration_and_limits(shop):
    t, c, _, owner, admin = shop
    order(shop, slots=2)
    c.until = now() + timedelta(days=15)
    c.save()
    assert order(shop, "max", 2).price == 150000
    with pytest.raises(Fault):
        order(shop, "business", 11)
    assert order(shop, "max", 3).price == 150000
    end = c.until
    order(shop, "original", 1)
    assert c.until == end and c.slots == 3 and c.billing["next"]["slots"] == 1


def test_catalogue_and_archive(shop):
    t, c, _, owner, admin = shop
    order(shop, slots=2)
    doc = catalogue().published
    doc["plans"][0].update(mode="new", extra=190000)
    publish(admin, t, doc)
    assert query("company", {"id": c.id}, owner)["plans"][0]["extra"] == 150000
    assert order(shop, slots=2).price == 300000
    doc["plans"][0]["archive"] = "stop"
    publish(admin, t, doc)
    assert "original" not in [
        p["id"] for p in query("company", {"id": c.pk}, owner)["plans"]
    ]
    with pytest.raises(Fault):
        order(shop, slots=2)
    assert order(shop, slots=3).detail["rate"] == 450000


def test_admin_and_concurrent_bill(shop):
    t, c, _, owner, admin = shop

    def adjust(action, **args):
        c.refresh_from_db()
        act(
            admin,
            t,
            "admin/adjust",
            carrier=c.pk,
            revision=c.billing_revision,
            reason="Тест",
            action=action,
            **args,
        )

    adjust("discount", percent=10)
    adjust("balance", amount=100000)
    c.refresh_from_db()
    args = dict(
        carrier=c.pk,
        revision=c.billing_revision,
        generation=catalogue().generation,
        plan="original",
        slots=1,
    )
    q = quote(owner, args)
    assert q["due"] == 35000
    req = dict(args, token=q["token"])
    key = str(uuid4())
    first = act(owner, t, "company/invoice", key=key, **req)
    assert first == act(owner, t, "company/invoice", key=key, **req)
    with pytest.raises(Fault):
        act(owner, t, "company/invoice", **req)
    with pytest.raises(Fault):
        adjust("balance", amount=-1)
    act(owner, t, "company/void", id=first["invoice"])
    adjust("balance", amount=40000)
    assert order(shop).paid and c.balance == 5000
    adjust("extend", days=5)
    c.refresh_from_db()
    assert c.billing["next"]["kind"] == "grant"


def test_invalid_draft_stays_private(shop):
    t, c, _, owner, admin = shop
    cat = catalogue()
    draft = deepcopy(cat.published)
    draft["trial"]["slots"] = 11
    with pytest.raises(Fault):
        publish(admin, t, draft)
    assert catalogue().published == cat.published and catalogue().draft == draft
    with pytest.raises(Fault):
        act(admin, t, "admin/plan", action="discard", revision=cat.revision)
    with pytest.raises(Fault):
        act(owner, t, "admin/plan", action="discard", revision=cat.revision + 1)
    assert "catalogue" not in query("company", {"id": c.id}, owner)


def test_block_incompatible_trip_and_pause_templates(shop):
    t, c, _, owner, admin = shop
    p = Pattern.objects.create(carrier=c, spec={})
    act(
        admin,
        t,
        "admin/adjust",
        action="grant",
        plan="business",
        carrier=c.pk,
        slots=5,
        days=3,
        reason="Тест",
        revision=0,
        generation=catalogue().generation,
    )
    t.slot = 5
    t.save()
    with pytest.raises(Fault):
        act(
            admin,
            t,
            "admin/adjust",
            action="slots",
            carrier=c.pk,
            slots=3,
            reason="Тест",
            revision=1,
        )
    c.refresh_from_db()
    assert c.slots == 5 and Resource.objects.filter(trip=t).exists()
    c.until = now() - timedelta(seconds=1)
    c.save()
    tick()
    p.refresh_from_db()
    assert p.paused


def test_late_payment_after_trial(shop):
    t, c, _, owner, admin = shop
    start(shop)
    c.until = now() + timedelta(days=1)
    c.save()
    args = dict(
        carrier=c.pk,
        revision=c.billing_revision,
        generation=catalogue().generation,
        plan="original",
        slots=2,
        when="later",
    )
    q = quote(owner, args)
    with pytest.raises(Fault):
        act(owner, t, "company/invoice", token=q["token"] + "x", **args)
    result = act(owner, t, "company/invoice", token=q["token"], **args)
    from unittest.mock import patch

    later = c.until + timedelta(hours=1)
    with (
        patch("core.subscriptions.now", return_value=later),
        patch("core.billing.now", return_value=later),
    ):
        tick()
        c.refresh_from_db()
        assert not access(c)
        act(admin, t, "admin/pay", id=result["invoice"])
        c.refresh_from_db()
        assert c.until == later + timedelta(days=30) and access(c)


def test_archive_renewal_and_price_on_date(shop):
    t, c, _, owner, admin = shop
    order(shop, slots=2)
    doc = catalogue().published
    doc["plans"][0].update(
        mode="date",
        start=(c.until + timedelta(days=2)).date().isoformat(),
        extra=180000,
        archive="renew",
    )
    publish(admin, t, doc)
    sub = query("company", {"id": c.id}, owner)["subscription"]
    assert sub["renewal"]["extra"] == 150000 and sub["archive"] == "renew"
    assert order(shop, slots=2).price == 300000


def test_expiring_reservation_and_direct_access(shop):
    t, c, dispatcher, owner, admin = shop
    args = dict(
        carrier=c.pk,
        revision=c.billing_revision,
        generation=catalogue().generation,
        plan="original",
        slots=2,
    )
    with pytest.raises(Fault):
        quote(dispatcher, args)
    q = quote(owner, args)
    bill = act(owner, t, "company/invoice", token=q["token"], **args)
    Invoice.objects.filter(pk=bill["invoice"]).update(
        expires=now() - timedelta(minutes=1)
    )
    tick()
    with pytest.raises(Fault):
        act(admin, t, "admin/pay", id=bill["invoice"])
    assert order(shop).price == 150000


def test_migration_preserves_existing_terms_and_invoices():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    assert connection.settings_dict["NAME"].startswith("test_")
    executor = MigrationExecutor(connection)
    latest = executor.loader.graph.leaf_nodes()
    old = executor.migrate([("core", "0008_checkout")]).apps
    try:
        old.get_model("core", "Plan").objects.create(price=125000, days=14)
        old.get_model("core", "Plan").objects.create(price=149999, days=21)
        end = now() + timedelta(days=14)
        trial = now() - timedelta(days=7)
        companies = old.get_model("core", "Carrier").objects
        active = companies.create(
            name="Волга", state="active", slots=4, until=end, trial=trial
        )
        indefinite = companies.create(name="Лена", state="active", slots=3)
        pending = companies.create(name="Дон", state="pending")
        invoice = old.get_model("core", "Invoice").objects.create(
            carrier=active, slots=4, price=500000
        )
    finally:
        MigrationExecutor(connection).migrate(latest)
    from .models import Carrier

    cat = catalogue()
    assert cat.published["trial"]["days"] == 21
    c = Carrier.objects.get(pk=active.pk)
    assert (
        c.billing["plan"]["extra"] == 149999
        and c.slots == 4
        and c.until == end
        and c.trial == trial
    )
    assert features(c) == ["schedule", "stats", "dispatch", "owner"]
    assert access(Carrier.objects.get(pk=indefinite.pk))
    assert not access(Carrier.objects.get(pk=pending.pk))
    old_bill = Invoice.objects.get(pk=invoice.pk)
    assert (
        not old_bill.detail
        and not old_bill.paid
        and old_bill.price == 500000
        and old_bill.slots == 4
    )


def test_reconcile_only_once_and_keep_history(shop):
    t, c, _, owner, admin = shop
    bill = Invoice.objects.create(carrier=c, slots=3, price=450000)
    args = dict(id=bill.pk, reconcile=True, amount=bill.price, reason="Банк подтвердил")
    with pytest.raises(Fault):
        act(owner, t, "admin/pay", **args)
    with pytest.raises(Fault):
        act(admin, t, "admin/pay", id=bill.pk)
    act(admin, t, "admin/pay", **args)
    with pytest.raises(Fault):
        act(admin, t, "admin/pay", **args)
    c.refresh_from_db()
    assert c.balance == bill.price and not access(c)
    log = query("company", {"id": c.id}, owner)["events"]
    assert "reason" not in next(x for x in log if x["kind"] == "admin/pay")["info"]
    assert order(shop, slots=3).paid and c.balance == 0
