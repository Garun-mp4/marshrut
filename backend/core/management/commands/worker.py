import time

from core.jobs import tick, work
from django.core.management.base import BaseCommand
from django.db import close_old_connections


class Command(BaseCommand):
    def handle(self, **kwargs):
        last = 0
        while True:
            close_old_connections()
            if time.monotonic() - last > 30:
                tick()
                last = time.monotonic()
            for _ in range(200):
                if not work():
                    break
            time.sleep(2)
