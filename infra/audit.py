"""Run acceptance against a fresh loopback stack. Never reset an existing DB."""

import ipaddress
import os
import secrets
import shutil
import socket
import subprocess
import sys
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.request import urlopen
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
NAME = "mraudit" + uuid4().hex[:10]
LAB = ROOT / ".local" / NAME
WEB = LAB / "frontend"
PY = sys.executable
NPM = shutil.which("npm.cmd" if os.name == "nt" else "npm")
ENV = dict(
    os.environ,
    COMPOSE_PROJECT_NAME=NAME,
    MR_DB="marshrut_demo",
    MR_FIXTURES="1",
    MR_CHECKOUT="local",
    MR_SALES_PAUSED="0",
    MR_PAYOUTS_PAUSED="0",
    MR_ADMIN_EMAIL="platform@example.test",
    MR_EMAIL_HOST="127.0.0.1",
    MR_EMAIL_USER="",
    MR_EMAIL_PASSWORD="",
    MR_EMAIL_TLS="0",
    MR_EMAIL_SSL="0",
    MR_EMAIL_FROM="mail@marshrut.test",
    PGPASSWORD=secrets.token_urlsafe(24),
    PYTHONUTF8="1",
)
for key in (
    "COMPOSE_FILE",
    "MR_LOCAL",
    "MR_DAY",
    "MR_TRIP_INDEX",
    "MR_E2E_OFFSET",
    "MR_LONG_DAY",
    "MR_REHEARSAL",
    "MR_WAIT_SECONDS",
    "MR_DEMO_HOST",
    "HTTPS",
):
    ENV.pop(key, None)


def run(*args, cwd=LAB, capture=False):
    return subprocess.run(
        args,
        cwd=cwd,
        env=ENV,
        check=True,
        text=True,
        stdout=subprocess.PIPE if capture else None,
    ).stdout


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def service(stack, name, args, folder=LAB):
    log = stack.enter_context((LAB / ".local" / (name + ".log")).open("wb"))
    process = subprocess.Popen(
        args,
        cwd=folder,
        env=ENV,
        stdout=log,
        stderr=log,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )

    def stop():
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)

    stack.callback(stop)
    return process


def rehearsal(host, api, web, manage, smoke):
    """Serve a fresh demo on loopback, or one explicitly selected LAN address."""
    import json

    ip = ipaddress.IPv4Address(host)
    if not any(
        ip in ipaddress.ip_network(cidr)
        for cidr in ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    ):
        raise ValueError("Укажите локальный IPv4 компьютера")
    ENV.update(MR_DEMO_HOST=host, MR_WAIT_SECONDS="90")
    if smoke and host == "127.0.0.1":
        ENV.update(
            MR_DEMO_HOST="marshrut.test",
            __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS="marshrut.test",
        )
    ENV["MR_SITE_URL"] = f"http://127.0.0.1:{web}"
    manage("migrate")
    manage("access", "--init-admin")
    manage("demo")
    trip = json.loads(
        run(PY, "backend/manage.py", "feature_demo", "--examples", capture=True)
    )
    for number in ("70000000000", "70000000003", "71120000022"):
        manage("fixture_login", number)
    run(NPM, "ci", "--prefer-offline", "--no-audit", "--no-fund", cwd=WEB)
    run(NPM, "run", "build", cwd=WEB)
    base = f"http://{host}:{web}"
    with ExitStack() as stack:
        processes = [
            service(
                stack,
                "api",
                [
                    PY,
                    "backend/manage.py",
                    "runserver",
                    f"127.0.0.1:{api}",
                    "--noreload",
                ],
            ),
            service(stack, "worker", [PY, "backend/manage.py", "worker"]),
            service(
                stack,
                "web",
                [
                    "node",
                    "node_modules/vite/bin/vite.js",
                    "preview",
                    "--host",
                    host,
                    "--port",
                    str(web),
                    "--strictPort",
                ],
                WEB,
            ),
        ]
        for _ in range(60):
            try:
                with urlopen(
                    base + "/api/v1/trips?includeFull=1&date=" + trip["date"], timeout=2
                ) as response:
                    if any(
                        t["id"] == trip["id"] and t["free"] == 0
                        for t in json.load(response)["unavailable"]
                    ):
                        break
            except OSError:
                pass
            time.sleep(0.5)
        else:
            raise RuntimeError("Стенд не ответил. Проверьте логи в " + str(LAB))
        print(
            "Учебный стенд",
            base + "/app?date=" + trip["date"],
            "Почта",
            ENV["MR_MAIL_URL"],
            flush=True,
        )
        print(
            "Личные данные учебного входа", LAB / ".local" / "login-*.json", flush=True
        )
        if smoke:
            if host == "127.0.0.1":
                run(
                    "node",
                    "tests/rehearsal.mjs",
                    str(web),
                    str(trip["company"]),
                    str(trip["id"]),
                    cwd=WEB,
                )
            return
        try:
            while all(p.poll() is None for p in processes):
                time.sleep(1)
            raise RuntimeError(
                "Остановлена одна из служб. Проверьте логи в " + str(LAB)
            )
        except KeyboardInterrupt:
            pass


def main():
    import argparse

    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--features",
        action="store_true",
        help="Run all server and build checks, the three-role browser scenario and restore",
    )
    mode.add_argument(
        "--roles",
        action="store_true",
        help="Check registration, role switching, access, offline boarding and shifts",
    )
    mode.add_argument(
        "--admin",
        action="store_true",
        help="Check admin layouts, decisions, moderation, billing and applications",
    )
    mode.add_argument(
        "--checkout",
        action="store_true",
        help="Run purchase, refunds, wallet and mixed shift checks",
    )
    mode.add_argument("--demo", nargs="?", const="127.0.0.1", metavar="LAN_IP")
    parser.add_argument(
        "--smoke", action="store_true", help="Exit after verifying the demo"
    )
    options = parser.parse_args()
    if options.smoke and not options.demo:
        parser.error("--smoke requires --demo")
    if not NPM:
        raise RuntimeError("npm not found")
    LAB.mkdir(parents=True)
    (LAB / ".local").mkdir()
    print("Isolated checkout", LAB, flush=True)
    paths = run(
        "git",
        "ls-files",
        "-z",
        "backend",
        "frontend",
        "DESIGN.md",
        "docs/openapi.json",
        "infra/restore_check.py",
        cwd=ROOT,
        capture=True,
    )
    for rel in paths.strip("\0").split("\0"):
        target = LAB / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / rel, target)
    (LAB / "docs/screens").mkdir()
    source = (ROOT / "compose.yaml").read_text(encoding="utf-8")
    binding = "127.0.0.1:55437:5432"
    if source.count(binding) != 1:
        raise RuntimeError("Review database binding first")
    # A host with many retained rehearsals may have exhausted Docker's
    # automatic address pools. Never prune unrelated projects to free one.
    if subnet := ENV.get("MR_AUDIT_SUBNET"):
        network = ipaddress.IPv4Network(subnet)
        if network.prefixlen != 28 or not any(
            network.subnet_of(ipaddress.IPv4Network(block))
            for block in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
        ):
            raise ValueError("MR_AUDIT_SUBNET must be a free private IPv4 /28")
        source += f"\nnetworks:\n  default:\n    ipam:\n      config:\n        - subnet: {network}\n"
    for port_number in (8025, 1025):
        endpoint = f"127.0.0.1:{port_number}:{port_number}"
        if source.count(endpoint) != 1:
            raise RuntimeError("Review Mailpit binding first")
        source = source.replace(endpoint, f"127.0.0.1::{port_number}")
    (LAB / "compose.yaml").write_text(
        source.replace(binding, "127.0.0.1::5432"), encoding="utf-8"
    )
    run("docker", "info", "--format", "{{.ServerVersion}}")
    run("docker", "compose", "up", "-d", "--wait", "db", "mail")
    try:
        db = run("docker", "compose", "port", "db", "5432", capture=True).strip()
        if not db.startswith("127.0.0.1:") or db.endswith(":55437"):
            raise RuntimeError(db)
        smtp, mail = [
            run("docker", "compose", "port", "mail", p, capture=True).strip()
            for p in ("1025", "8025")
        ]
        if not all(x.startswith("127.0.0.1:") for x in (smtp, mail)):
            raise RuntimeError("Mail sandbox must be local")
        api, web = port(), port()
        if api == web or min(api, web) <= 8000:
            raise RuntimeError("Unexpected local ports")
        ENV.update(
            MR_PY=PY,
            MR_EMAIL_PORT=smtp.split(":")[1],
            MR_MAIL_URL="http://" + mail,
            MR_SITE_URL=f"http://localhost:{web}",
            MR_PG_PORT=db.split(":")[1],
            MR_TEST_API=str(api),
            MR_UPDATE_SW="1",
            MR_AUDIT_API=str(api),
            MR_BASE=f"http://localhost:{web}",
            MR_LOCAL=str(LAB / ".local"),
        )
        print("DB", db, "API", api, "Web", web, flush=True)

        def manage(*command):
            run(PY, "backend/manage.py", *command)

        if options.demo:
            return rehearsal(options.demo, api, web, manage, options.smoke)
        # A test-only HTTP hostname exercises the phone fallback without
        # publishing the audit service on the LAN.
        ENV.update(
            MR_DEMO_HOST="marshrut.test",
            __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS="marshrut.test",
        )
        manage("check")
        manage("makemigrations", "--check", "--dry-run")
        manage("migrate", "core", "0001")
        manage(
            "shell",
            "-c",
            "from django.db import connection; c=connection.cursor(); c.execute(\"INSERT INTO core_account(id,phone,name,profile,admin,prefs,epoch) VALUES (100000,'71600000001','Before','',false,'{}',1)\")",
        )
        manage("migrate")
        manage(
            "shell",
            "-c",
            "from core.models import Account; a=Account.objects.get(pk=100000); assert a.name=='Before' and a.epoch==2 and a.pin_hash==''",
        )
        manage("access", "--init-admin")
        manage("demo")
        run(
            PY,
            "-m",
            "pytest",
            "backend",
            "-c",
            "backend/pytest.ini",
            "-q",
            "-s",
        )
        run(NPM, "ci", "--prefer-offline", "--no-audit", "--no-fund", cwd=WEB)
        types = WEB / "src/api.d.ts"
        expected = types.read_text(encoding="utf-8")
        run(NPM, "run", "contract", cwd=WEB)
        if expected != types.read_text(encoding="utf-8"):
            raise RuntimeError("Refresh src/api.d.ts")
        run(NPM, "test", cwd=WEB)
        run(NPM, "run", "build", cwd=WEB)
        run(NPM, "run", "test:design", cwd=WEB)
        failed = []
        with ExitStack() as stack:
            processes = [
                service(
                    stack,
                    "api",
                    [
                        PY,
                        "backend/manage.py",
                        "runserver",
                        f"127.0.0.1:{api}",
                        "--noreload",
                    ],
                ),
                service(stack, "worker", [PY, "backend/manage.py", "worker"]),
                service(
                    stack,
                    "web",
                    [
                        "node",
                        "node_modules/vite/bin/vite.js",
                        "preview",
                        "--port",
                        str(web),
                        "--strictPort",
                    ],
                    WEB,
                ),
            ]
            for _ in range(60):
                if any(p.poll() is not None for p in processes):
                    raise RuntimeError("Service stopped. See isolated logs")
                try:
                    with urlopen(ENV["MR_BASE"] + "/api/v1/me", timeout=2) as res:
                        if res.read() == b"{}" and "GET /api/v1/me" in (
                            LAB / ".local/api.log"
                        ).read_text(errors="replace"):
                            break
                except OSError:
                    pass
                time.sleep(0.5)
            else:
                raise RuntimeError("Could not verify local API target")
            cases = (
                "onboarding",
                "admin",
                "brand",
                "cards",
                "trip",
                "layout",
                "layout webkit",
                "navigation",
                "resilience",
                "profile",
                "planning",
                "searchTools",
                "checkoutRecovery",
                "decisions",
                "orders",
                "ticket",
                "account",
                "roster",
                "e2e landing",
                "operations",
                "workspace",
                "workspace webkit",
                "recovery",
                "road",
                "roles",
                "management history",
                "features",
                "access",
            )
            if options.checkout:
                cases = (
                    "features",
                    "checkoutRecovery",
                    "decisions",
                    "e2e landing",
                    "operations",
                    "road",
                    "management history",
                    "access",
                )
            if options.admin:
                cases = (
                    "admin",
                    "decisions",
                    "e2e landing",
                    "operations",
                    "management history",
                )
            if options.roles:
                cases = (
                    "onboarding",
                    "account",
                    "roster",
                    "recovery",
                    "roles",
                    "features",
                )
            for case in ("features",) if options.features else cases:
                name, *args = case.split()
                ENV["DAY_OFFSET"] = "14" if args else "13"
                print("Browser", case, flush=True)
                try:
                    run("node", f"tests/{name}.mjs", *args, cwd=WEB)
                except subprocess.CalledProcessError:
                    failed.append(case)
            if any(p.poll() is not None for p in processes):
                failed.append("services")
        run(PY, "infra/restore_check.py")
        if failed:
            raise RuntimeError(failed)
    finally:
        try:
            run("docker", "compose", "down", "--volumes")
        finally:
            # Each run installs its own dependencies. Keep evidence and database
            # backups, but don't leave a full browser build behind after exit.
            for folder in (WEB / "node_modules", WEB / "dist"):
                if folder.is_dir() and folder.resolve() == folder:
                    try:
                        shutil.rmtree(folder)
                    except OSError as exc:
                        print(f"Could not clean {folder}: {exc}", file=sys.stderr)


if __name__ == "__main__":
    main()
