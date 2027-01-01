"""Close legacy demo reservations once. Preserve records for history and audit."""

import json

from core.common import bump
from core.models import Cutover, Job, Notice, Proposal, Request, Trip
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.timezone import now

KEY = "prepay-v1"
REASON = "Переход на онлайн-оплату. Оформите поездку заново."


@transaction.atomic
def transition(apply):
    at = now()
    # Workers and all sellers must acquire this same trip lock.
    trips = list(
        Trip.objects.select_for_update().filter(demo=True, start__gt=at).order_by("pk")
    )
    if Cutover.objects.filter(pk=KEY).exists():
        return dict(already=True)
    stats = dict(orders=0, seats=0, requests=0, at=at.isoformat())
    for t in trips:
        if t.state.get("phase", "ready") != "ready" or t.state.get("cancel"):
            continue
        orders = list(
            t.order_set.filter(
                created__lt=at,
                source="web",
                status__in=["confirmed", "hold", "waiting"],
            ).exclude(detail__has_key="prepay")
        )
        pending = list(
            Request.objects.filter(
                trip=t, created__lt=at, state__in=["offered", "queued"]
            ).exclude(proposal__order__detail__has_key="prepay")
        )
        if not (orders or pending):
            continue
        if t.state.get("replacement") and apply:
            raise CommandError(f"Сначала завершите замену на рейсе {t.pk}")
        for r in pending:
            stats["requests"] += 1
            if apply:
                Proposal.objects.filter(request=r, state="open").update(
                    state="ended", ended=at
                )
                Notice.objects.filter(trip=t, source=f"wait:{r.pk}:offered").update(
                    actionable=False, resolution=REASON
                )
                Job.objects.filter(
                    trip=t, payload__request=r.pk, state__in=["queued", "waiting"]
                ).update(state="cancelled")
                r.state = "ended"
                r.reason = REASON
                r.save()
        for o in orders:
            stats["orders"] += 1
            stats["seats"] += o.seat_set.filter(active=True).count()
            if not apply:
                continue
            for s in o.seat_set.filter(active=True):
                if s.state.get("board") or s.state.get("paid"):
                    raise CommandError(f"Проверьте посадку или оплату на рейсе {t.pk}")
                s.active = False
                s.state["cancelled"] = True
                s.save()
            o.status = "cancelled"
            o.expires = None
            o.detail["cutover"] = KEY
            o.save()
            if o.id in t.state.get("waiting", []):
                t.state["waiting"].remove(o.id)
            Job.objects.filter(
                trip=t, payload__order=o.pk, state__in=["queued", "waiting"]
            ).update(state="cancelled")
            Notice.objects.filter(order=o, actionable=True).update(
                actionable=False, resolution=REASON
            )
        if apply:
            bump(t)
    if apply:
        Cutover.objects.create(key=KEY, at=at, counts=stats)
    return stats


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true")

    def handle(self, apply, **options):
        self.stdout.write(json.dumps(transition(apply)))
