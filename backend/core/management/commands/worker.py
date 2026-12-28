import time

from core.jobs import tick, work
from django.core.management.base import BaseCommand
from django.db import OperationalError, close_old_connections, connections


class Command(BaseCommand):
    def handle(self, **kwargs):
        last = 0
        while True:
            close_old_connections()
            try:
                if not last or time.monotonic() - last > 30:
                    tick()
                    last = time.monotonic()
                for _ in range(200):
                    if not work():
                        break
            except OperationalError:
                connections.close_all()
                self.stderr.write(
                    "Нет связи с БД. Повтор обработки очереди через 2 секунды."
                )
            time.sleep(2)
