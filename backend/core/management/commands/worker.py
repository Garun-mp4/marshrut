import time

from core import ledger, money_worker
from core.jobs import tick, work
from core.models import AuthLimit, MailAction, now
from django.core.management.base import BaseCommand
from django.db import OperationalError, close_old_connections, connections


class Command(BaseCommand):
    def handle(self, **kwargs):
        last = 0
        while True:
            close_old_connections()
            try:
                if not last or time.monotonic() - last > 30:
                    AuthLimit.objects.filter(until__lte=now()).delete()
                    MailAction.objects.filter(expires__lte=now()).delete()
                    tick()
                    ledger.maturity()
                    last = time.monotonic()
                money_worker.release_timeouts()
                for _ in range(20):
                    if not money_worker.work():
                        break
                for _ in range(200):
                    if not work():
                        break
            except OperationalError:
                connections.close_all()
                self.stderr.write(
                    "Нет связи с БД. Повтор обработки очереди через 2 секунды."
                )
            time.sleep(2)
