"""Bootstrap the single administrator or enrol a verified legacy owner."""

import os

from core.auth import address, issue
from core.common import Fault
from core.letters import LINK_MINUTES
from core.models import Account
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction


class Command(BaseCommand):
    def add_arguments(self, parser):
        group = parser.add_mutually_exclusive_group(required=True)
        group.add_argument("--init-admin", action="store_true")
        group.add_argument("--legacy", type=int, metavar="ACCOUNT_ID")

    @transaction.atomic
    def handle(self, init_admin, legacy, **opts):
        with connection.cursor() as cursor:
            cursor.execute("LOCK TABLE core_account IN SHARE ROW EXCLUSIVE MODE")
        if init_admin:
            if Account.objects.filter(admin=True).exists():
                self.stdout.write("Администратор уже существует. Доступ не изменён.")
                return
            user = Account.objects.create(admin=True, name="Администратор")
        else:
            user = Account.objects.filter(pk=legacy, email=None).first()
            if not user:
                raise CommandError("Нужна существующая запись без почты")
            self.stdout.write(f"ID {user.pk}, {user.name}, администратор: {user.admin}")
            proof = input(
                "После очной сверки документов и архивного заказа или кадровых данных введите номер акта проверки: "
            ).strip()
            if len(proof) < 6 or input(
                f"Подтвердите проверку вводом ID {user.pk}: "
            ) != str(user.pk):
                raise CommandError("Личность не подтверждена")
        try:
            email = address(
                os.getenv("MR_ADMIN_EMAIL")
                if init_admin and os.getenv("MR_ADMIN_EMAIL")
                else input("Проверенный адрес получателя: ")
            )
            if Account.objects.filter(email=email).exists():
                raise CommandError("Адрес занят. Объединение аккаунтов запрещено.")
            issue("activate", email, user)
        except Fault as exc:
            raise CommandError(exc.body["error"]) from None
        self.stdout.write(
            f"Письмо активации отправлено для ID {user.pk}. Срок {LINK_MINUTES} минут."
        )
