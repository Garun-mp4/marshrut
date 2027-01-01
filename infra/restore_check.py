"""Round-trip a local demo backup to a separate disposable PostgreSQL database."""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from cryptography.fernet import Fernet

parser = argparse.ArgumentParser()
parser.add_argument(
    "--cutover-preview",
    action="store_true",
    help="Rehearse prepaid migration on restored DB only",
)
args = parser.parse_args()
base = Path(__file__).resolve().parents[1]
os.chdir(base)
local = base / ".local"
local.mkdir(exist_ok=True)
key = local / "backup.key"
if not key.exists():
    key.write_bytes(Fernet.generate_key())
box = Fernet(key.read_bytes())


def pg(*args, body=None):
    return subprocess.run(
        ["docker", "compose", "exec", "-T", "db", *args],
        check=True,
        input=body,
        stdout=subprocess.PIPE,
    ).stdout


def report(db):
    sql = """SELECT json_build_object('orders',(SELECT count(*) FROM core_order),
 'active',(SELECT count(*) FROM core_seat WHERE active),
 'jobs',(SELECT count(*) FROM core_job),
 'seats',(SELECT md5(string_agg(concat_ws('|',trip_id,seat,span,active,order_id,fare,mass,state),',' order by id)) FROM core_seat),
 'status',(SELECT md5(string_agg(concat_ws('|',id,code,status),',' order by id)) FROM core_order),
 'constraint',(SELECT count(*) FROM pg_constraint WHERE conname='no_double_booking'))"""
    result = json.loads(pg("psql", "-At", "-U", "postgres", "-d", db, "-c", sql))
    # Compare every column of every application row, without writing raw data to logs.
    tables = (
        pg(
            "psql",
            "-At",
            "-U",
            "postgres",
            "-d",
            db,
            "-c",
            "SELECT tablename FROM pg_tables WHERE schemaname='public' AND left(tablename,5)='core_' ORDER BY 1",
        )
        .decode()
        .splitlines()
    )
    import re

    if not tables or any(not re.fullmatch(r"core_[a-z_]+", name) for name in tables):
        raise ValueError("Unexpected application schema")
    assert {
        "core_notice",
        "core_shift",
        "core_duty",
        "core_charge",
        "core_movement",
        "core_request",
        "core_proposal",
    } <= set(tables)
    query = " UNION ALL ".join(
        f"SELECT '{name}',count(*),md5(string_agg(to_jsonb(r)::text,',' ORDER BY {'key' if name == 'core_cutover' else 'id'})) FROM {name} r"
        for name in tables
    )
    result["tables"] = pg(
        "psql", "-v", "ON_ERROR_STOP=1", "-At", "-U", "postgres", "-d", db, "-c", query
    )
    return result


start = perf_counter()
db = "marshrut_demo"
target = "mr_restore_" + uuid4().hex
before = report(db)
backup = local / (target + ".dump.enc")
backup.write_bytes(box.encrypt(pg("pg_dump", "-Fc", "-U", "postgres", db)))
pg("createdb", "-U", "postgres", target)
try:
    pg(
        "pg_restore",
        "-U",
        "postgres",
        "--exit-on-error",
        "-d",
        target,
        body=box.decrypt(backup.read_bytes()),
    )
    after = report(target)
    assert before == after and after["constraint"] == 1 and after["active"] > 0
    print(
        "Compared",
        len(after.pop("tables").splitlines()),
        "tables. Restored",
        after,
        "seconds",
        round(perf_counter() - start, 2),
    )
    if args.cutover_preview:

        def manage(*command):
            env = dict(
                os.environ,
                MR_DB=target,
                MR_PG_PORT="55437",
                MR_PG_HOST="127.0.0.1",
                MR_LOCAL=str(local / "compose-state"),
                MR_CHECKOUT="local",
            )
            return subprocess.check_output(
                [sys.executable, "backend/manage.py", *command], env=env, text=True
            )

        manage("migrate", "--noinput")
        preview = json.loads(manage("prepay_cutover"))
        actual = json.loads(manage("prepay_cutover", "--apply"))
        assert {k: v for k, v in preview.items() if k != "at"} == {
            k: v for k, v in actual.items() if k != "at"
        }
        assert json.loads(manage("prepay_cutover", "--apply")) == {"already": True}
        print("Rehearsed", actual)
    print("Encrypted backup", backup.name)
finally:
    pg("dropdb", "-U", "postgres", target)
