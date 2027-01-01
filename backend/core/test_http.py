"""HTTP load on pytest-django's disposable PostgreSQL database only."""

import json
import os
from concurrent.futures import ThreadPoolExecutor
from socketserver import ThreadingMixIn
from threading import Barrier, Thread
from time import perf_counter
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener
from uuid import uuid4

import pytest
from django.core.servers.basehttp import WSGIRequestHandler
from django.core.wsgi import get_wsgi_application
from django.test import Client

from .management.commands.demo import seed
from .management.commands.runserver import DemoServer
from .models import Account, Event, Order, Trip


def session(user):
    import secrets

    from django.contrib.auth.hashers import make_password
    from django.utils.timezone import now

    password = secrets.token_urlsafe(24)
    user.email = f"load{user.pk}@example.test"
    user.password = make_password(password)
    user.verified_at = now()
    user.save(update_fields=["email", "password", "verified_at"])
    client = Client(enforce_csrf_checks=True)
    client.get("/api/v1/me")
    assert (
        client.post(
            "/api/v1/auth/login",
            dict(email=user.email, password=password),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=client.cookies["mr_csrf"].value,
        ).json()["id"]
        == user.pk
    )
    return {
        "Cookie": "; ".join(
            c.OutputString().split(";")[0] for c in client.cookies.values()
        ),
        "X-CSRFToken": client.cookies["mr_csrf"].value,
        "Content-Type": "application/json",
    }


@pytest.fixture
def http_server(transactional_db):
    # Same WSGI class and threading mode as manage.py runserver.
    class LocalServer(ThreadingMixIn, DemoServer):
        daemon_threads = True

    with LocalServer(("127.0.0.1", 0), WSGIRequestHandler) as server:
        server.set_app(get_wsgi_application())
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            worker.join(timeout=10)


@pytest.mark.django_db(transaction=True)
def test_sales_http(http_server):
    live_server = http_server
    seed()
    users = Account.objects.bulk_create(
        [Account(phone=str(71500000000 + i)) for i in range(50)]
    )
    headers = [session(u) for u in users]
    trips = list(
        Trip.objects.filter(
            driver__phone="70000000002", spec__stops__0__city="Астрахань"
        ).order_by("start")
    )[1:]

    # Reuse a client per session. Building one inside the timed path reloads
    # the Windows certificate store even for plain loopback HTTP.
    clients = {id(h): build_opener(ProxyHandler({})) for h in headers}

    def http(h, path, body=None):
        req = Request(
            str(live_server) + "/api/v1/" + path,
            None if body is None else json.dumps(body).encode(),
            headers={**h, "Idempotency-Key": str(uuid4())},
        )
        try:
            with clients[id(h)].open(req, timeout=10) as res:
                return json.load(res)
        except HTTPError as exc:
            with exc:
                return json.load(exc)

    timings = {}

    def wave(name, fn):
        gate = Barrier(50)

        def run(i):
            gate.wait(timeout=20)
            start = perf_counter()
            try:
                status = fn(i)
            except Exception as exc:
                status = type(exc).__name__
            return status, perf_counter() - start

        with ThreadPoolExecutor(50) as pool:
            start = perf_counter()
            r = list(pool.map(run, range(50)))
        counts = {str(k): sum(x == k for x, _ in r) for k, _ in r}
        timings[name] = sorted(y for _, y in r)[47]
        print(
            name,
            counts,
            "p95",
            round(timings[name], 3),
            "duration",
            round(perf_counter() - start, 3),
        )
        return counts

    def hold(i, t, n, a=0, b=1):
        return http(
            headers[i],
            "holds",
            dict(
                trip=t.id,
                a=a,
                b=b,
                items=[dict(seat=n)],
                price=t.spec["fares"][f"{a}-{b}"],
            ),
        )

    def buy(i, t, n, a=0, b=1):
        h = hold(i, t, n, a, b)
        if "id" not in h:
            return h.get("code", "error")
        person = dict(
            seat=n,
            name="Пример Демо",
            birth="2000-01-01",
            country="Россия",
            type="пример",
            number="test",
            gender="М",
            self=True,
        )
        return http(
            headers[i], "orders", dict(trip=t.id, order=h["id"], people=[person])
        )

    from .money_worker import work

    def checkout(i, x):
        assert "id" in http(
            headers[i], "orders/" + x["id"] + "/payments", {"amount": x["total"]}
        )

    orders = {}

    def sale(i):
        x = buy(i, trips[i // 10], [1, 2, 4, 6, 7, 8, 9, 10, 11, 13][i % 10])
        orders[i] = x
        return x.get("status", x.get("code")) if isinstance(x, dict) else x

    def compete(i):
        x = hold(i, trips[5], 7)
        return x.get("status", x.get("code"))

    search = wave(
        "GET trips",
        lambda i: len(http(headers[i], "trips?date=" + str(trips[i % 5].day))["items"]),
    )
    sales = wave("POST holds + orders", sale)
    conflicts = wave("POST holds #7", compete)
    assert (
        search == {"2": 50}
        and sales == {"hold": 50}
        and conflicts == {"hold": 1, "SEAT_TAKEN": 49}
    )
    assert not Order.objects.filter(buyer__in=users, status="confirmed").exists()
    for i, x in orders.items():
        checkout(i, x)
    while work():
        pass
    assert Order.objects.filter(buyer__in=users, status="confirmed").count() == 50
    assert Event.objects.filter(actor__in=users, kind="holds").count() == 51
    t = Trip.objects.filter(spec__stops__0__city="Махачкала").order_by("start")[1]
    manager = Account.objects.get(phone="70000000003")
    from .test_acceptance import visit

    visit(t, manager, "arrive")
    visit(t, manager, "board", seatId=t.seat_set.get().pk)
    visit(t, manager, "close")
    visit(t, manager, "depart")
    driver = session(t.driver)
    clients[id(driver)] = build_opener(ProxyHandler({}))
    path = f"trips/{t.id}/manifest?device=load"
    http(driver, path)
    start = perf_counter()
    x = buy(0, t, 7, 1, 3)
    checkout(0, x)
    assert work()
    assert http(headers[0], "orders/" + x["id"])["status"] == "waiting"
    m = http(driver, path)
    assert x["id"] in m["state"]["waiting"]
    http(
        driver,
        "manifest-receipts",
        dict(
            trip=t.id,
            device="load",
            rev=m["rev"],
            assignment=m["assignment"],
            order=x["id"],
        ),
    )
    assert work()
    assert http(headers[0], "orders/" + x["id"])["status"] == "confirmed"
    print("road HTTP, immediate receipt", round(perf_counter() - start, 3))
    if os.getenv("MR_CHECK_P95") == "1":
        for name, seconds in timings.items():
            target = 1 if name == "GET trips" else 2
            assert seconds <= target, f"{name} p95 {seconds:.4f}s > {target}s"
