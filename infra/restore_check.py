"""Round-trip a local demo backup to a separate disposable PostgreSQL database."""

import json
import os
import subprocess
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from cryptography.fernet import Fernet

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
        f"SELECT '{name}',count(*),md5(string_agg(to_jsonb(r)::text,',' ORDER BY id)) FROM {name} r"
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
finally:
    pg("dropdb", "-U", "postgres", target)
