"""Run acceptance against a fresh loopback stack. Never reset an existing DB."""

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


def main():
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
    (LAB / "compose.yaml").write_text(
        source.replace(binding, "127.0.0.1::5432"), encoding="utf-8"
    )
    run("docker", "info", "--format", "{{.ServerVersion}}")
    run("docker", "compose", "up", "-d", "--wait")
    try:
        db = run("docker", "compose", "port", "db", "5432", capture=True).strip()
        if not db.startswith("127.0.0.1:") or db.endswith(":55437"):
            raise RuntimeError(db)
        api, web = port(), port()
        if api == web or min(api, web) <= 8000:
            raise RuntimeError("Unexpected local ports")
        ENV.update(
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
            "from core.models import Account; a=Account.objects.get(pk=100000); assert a.name=='Before' and a.epoch==1 and a.pin_hash==''",
        )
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
            for case in (
                "brand",
                "cards",
                "trip",
                "layout",
                "layout webkit",
                "navigation",
                "resilience",
                "profile",
                "searchTools",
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
            ):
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
        run("docker", "compose", "stop", "db")


if __name__ == "__main__":
    main()
