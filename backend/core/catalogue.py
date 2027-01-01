"""Publishing changes the visible catalogue atomically, never a paid snapshot."""

import re
from copy import deepcopy
from datetime import date

from django.utils.timezone import localdate

from .common import check
from .models import Catalogue, Plan, TariffVersion

FEATURES = ["schedule", "stats", "dispatch", "owner"]
TERMS = ("base", "included", "extra", "level", "limit", "features")


def initial():
    # Also used after a fixture flush (which clears migration data).
    old = Plan.objects.order_by("-pk").first() or Plan()
    plan = dict(
        id="original",
        name="Основной",
        description="",
        base=0,
        included=0,
        extra=old.price,
        limit=100,
        level=1,
        version=1,
        features=FEATURES,
        archive="",
        mode="renew",
        start="",
    )
    return dict(
        plans=[plan], featured="", trial=dict(days=old.days, plan="original", slots=1)
    )


def catalogue(lock=False):
    qs = Catalogue.objects.select_for_update() if lock else Catalogue.objects
    obj, created = qs.get_or_create(
        pk=1, defaults=dict(generation=1, published=initial)
    )
    if created:
        TariffVersion.objects.get_or_create(
            tariff="original",
            generation=1,
            defaults={"terms": obj.published["plans"][0]},
        )
    return obj


def integer(n, low, high):
    return type(n) is int and low <= n <= high


def validate(doc, *, draft=False):
    plans = doc["plans"]
    check(
        isinstance(plans, list) and 1 <= len(plans) <= 500, "Проверьте список тарифов"
    )
    ids = set()
    live = {}
    for p in plans:
        key = p["id"]
        check(
            isinstance(key, str)
            and re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", key)
            and key not in ids
        )
        ids.add(key)
        check(
            isinstance(p["name"], str)
            and 0 < len(p["name"].strip()) <= 80
            and isinstance(p["description"], str)
            and len(p["description"]) <= 500,
            "Проверьте название и описание тарифа",
        )
        p["name"] = p["name"].strip()
        check(
            integer(p["level"], 1, 999)
            and integer(p["limit"], 1, 100)
            and integer(p["included"], 0, p["limit"]),
            "Проверьте уровень и лимит слотов",
        )
        check(
            integer(p["base"], 0, 2147483647)
            and integer(p["extra"], 0, 2147483647)
            and (p["base"] > 0) == (p["included"] > 0)
            and (p["extra"] > 0 or p["limit"] == p["included"]),
            "Проверьте цену пакета и дополнительных слотов",
        )
        check(isinstance(p["features"], list) and set(p["features"]) <= set(FEATURES))
        p["features"] = [k for k in FEATURES if k in p["features"]]
        check(
            p["archive"] in ("", "renew", "stop")
            and p["mode"] in ("new", "renew", "date")
        )
        check(
            set(p)
            == {
                "id",
                "name",
                "description",
                "archive",
                "mode",
                "start",
                "version",
                *TERMS,
            }
        )
        check(integer(p["version"], 0, 2**53 - 1) and isinstance(p["start"], str))
        if p["mode"] == "date":
            date.fromisoformat(p["start"])
        else:
            p["start"] = ""
        if not p["archive"]:
            live[key] = p
    check(live, "Оставьте хотя бы один доступный тариф")
    check(
        isinstance(doc["featured"], str)
        and (not doc["featured"] or doc["featured"] in live),
        "Выберите доступный тариф для выделения",
    )
    trial = doc["trial"]
    check(integer(trial["days"], 0, 36500), "Проверьте число бесплатных дней")
    check(isinstance(trial["plan"], str) and integer(trial["slots"], 1, 100))
    if trial["days"] and not draft:
        check(trial["plan"] in live, "Выберите другой тариф для пробного периода")
        check(
            integer(trial["slots"], 1, live[trial["plan"]]["limit"]),
            "Пробных слотов больше, чем допускает тариф",
        )
    check(
        set(doc) == {"plans", "featured", "trial"}
        and set(trial) == {"days", "slots", "plan"}
    )


def edit(d, e):
    cat = catalogue(True)
    check(
        d.get("revision") == cat.revision,
        "Витрина изменилась. Сверьте изменения перед сохранением.",
        "STALE_CATALOGUE",
    )
    action = d["action"]
    if action == "save":
        doc = d["document"]
        # A draft can be temporarily inconsistent, for example while replacing
        # the trial tariff. Only a fully validated document may go live.
        validate(doc, draft=True)
        cat.draft = doc
    elif action == "discard":
        cat.draft = {}
    else:
        check(action == "publish" and cat.draft, "Нет изменений для публикации")
        doc = deepcopy(cat.draft)
        validate(doc)
        previous = {p["id"]: p for p in cat.published["plans"]}
        check(
            previous.keys() <= {p["id"] for p in doc["plans"]},
            "Используйте архив вместо удаления",
        )
        cat.generation += 1
        changed = []
        for p in doc["plans"]:
            old = previous.get(p["id"])
            p["version"] = old["version"] if old else 0
            if old and all(p[k] == old[k] for k in TERMS):
                p.update(mode=old["mode"], start=old["start"])
            if old != p:
                if p["mode"] == "date" and (
                    not old or any(p[k] != old[k] for k in TERMS)
                ):
                    check(
                        date.fromisoformat(p["start"]) >= localdate(),
                        "Укажите сегодняшнюю или будущую дату",
                    )
                p["version"] = cat.generation
                TariffVersion.objects.create(
                    tariff=p["id"], generation=cat.generation, terms=p
                )
                changed.append(p["name"])
        e.info = dict(
            generation=cat.generation,
            changed=changed,
            featured=doc["featured"],
            order=[p["id"] for p in doc["plans"] if not p["archive"]],
            trial=doc["trial"],
        )
        cat.published = doc
        cat.draft = {}
    cat.revision += 1
    cat.save()
    return dict(revision=cat.revision, generation=cat.generation)


def renewal(current, listed, start):
    """Select the last applicable revision, even across several pending edits."""
    if current["version"] == listed["version"]:
        return current
    rows = TariffVersion.objects.filter(
        tariff=listed["id"],
        generation__gt=current["version"],
        generation__lte=listed["version"],
    ).order_by("generation")
    for row in rows:
        p = row.terms
        if p["mode"] == "renew" or (
            p["mode"] == "date" and p["start"] <= localdate(start).isoformat()
        ):
            current = p
    return current
