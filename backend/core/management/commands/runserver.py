"""Local demo only. Leave room in the accept queue for a burst of 50 clients."""

from django.core.management.commands.runserver import Command as DjangoRunserver
from django.core.servers.basehttp import WSGIServer


class DemoServer(WSGIServer):
    request_queue_size = 128


class Command(DjangoRunserver):
    server_cls = DemoServer
