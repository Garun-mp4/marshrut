"""Private provisioning for the disposable browser regression suite only."""

import json
import re
import secrets

from core.models import Account, now
from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("number")

    @transaction.atomic
    def handle(self, number, **opts):
        if (
            not settings.MR_FIXTURES
            or not settings.BASE.name.startswith("mraudit")
            or settings.LOCAL.resolve() != settings.BASE / ".local"
            or settings.DATABASES["default"]["PORT"] == "55437"
            or not re.fullmatch(r"7\d{10}", number)
        ):
            raise CommandError("Только изолированный аудит")
        path = settings.LOCAL / ("login-" + number + ".json")
        if path.exists():
            return
        if number == "70000000005":
            user = Account.objects.get(admin=True)
        else:
            user, _ = Account.objects.get_or_create(
                phone=number, defaults={"name": "Пассажир"}
            )
        if user.email or user.password:
            raise CommandError("Запись уже активна")
        password = secrets.token_urlsafe(22) + "Aa2-"
        user.email = number + "@example.test"
        user.verified_at = now()
        user.password = make_password(password)
        user.save()
        with path.open("x") as out:
            json.dump(dict(email=user.email, password=password), out)
        path.chmod(0o600)
