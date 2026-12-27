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
    return json.loads(pg("psql", "-At", "-U", "postgres", "-d", db, "-c", sql))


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
    print("Restored", after, "seconds", round(perf_counter() - start, 2))
finally:
    pg("dropdb", "-U", "postgres", target)
