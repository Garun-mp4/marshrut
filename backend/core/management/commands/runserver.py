"""Local demo only. Leave room in the accept queue for a burst of 50 clients."""

from threading import BoundedSemaphore

from django.core.management.commands.runserver import Command as DjangoRunserver
from django.core.servers.basehttp import WSGIServer


class DemoServer(WSGIServer):
    request_queue_size = 128

    def set_app(self, application):
        # Bound local Argon2 memory and database contention per process.
        # Limit active WSGI calls, not sockets (keep-alive may sit idle).
        slots = BoundedSemaphore(4)

        def limited(environ, start_response):
            with slots:
                return application(environ, start_response)

        super().set_app(limited)


class Command(DjangoRunserver):
    server_cls = DemoServer
