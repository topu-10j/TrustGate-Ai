"""Synthetic pg_dump/pg_restore drill using two newly created tmpfs containers."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
from uuid import uuid4

IMAGE = os.environ.get("TRUSTGATE_PG_IMAGE") or json.loads(Path(__file__).with_name("scanners.json").read_text())["postgres"]


def docker(*args, data=None, env=None):
    return subprocess.run(["docker", *args], input=data, capture_output=True, check=True, env=env).stdout


def main():
    prefix = "trustgate-ci-restore-" + uuid4().hex[:12]
    created = []
    env = {**os.environ, "POSTGRES_PASSWORD": secrets.token_hex(32)}
    try:
        for suffix in ("source", "target"):
            name = prefix + "-" + suffix
            docker("run", "-d", "--name", name, "--network", "none",
                   "--tmpfs", "/var/lib/postgresql/data",
                   "-e", "POSTGRES_PASSWORD", "-e", "POSTGRES_USER=ci_restore",
                   "-e", "POSTGRES_DB=trustgate", IMAGE, env=env)
            created.append(name)
            for attempt in range(60):
                ready = subprocess.run(["docker", "exec", name, "pg_isready", "-U", "ci_restore", "-d", "trustgate"],
                                       capture_output=True)
                if ready.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError("Disposable PostgreSQL did not become ready")
        source, target = created
        docker("exec", "-i", source, "psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "ci_restore", "-d", "trustgate",
               data=b"CREATE TABLE restore_fixture(id integer PRIMARY KEY, label text); INSERT INTO restore_fixture VALUES(1,'synthetic-alpha'),(2,'synthetic-beta');")
        archive = docker("exec", source, "pg_dump", "-Fc", "-U", "ci_restore", "-d", "trustgate")
        digest = hashlib.sha256(archive).hexdigest()
        if hashlib.sha256(archive + b"corrupt").hexdigest() == digest:
            raise AssertionError("Corruption control failed")
        docker("exec", "-i", target, "pg_restore", "--exit-on-error", "--no-owner", "-U", "ci_restore", "-d", "trustgate", data=archive)
        query = ("exec", target, "psql", "-X", "-At", "-U", "ci_restore", "-d", "trustgate", "-c",
                 "SELECT string_agg(id::text || ':' || label, ',' ORDER BY id) FROM restore_fixture")
        if docker(*query).strip() != b"1:synthetic-alpha,2:synthetic-beta":
            raise AssertionError("Restored data differs")
        print("PASS isolated synthetic backup, corruption checksum control and restore contents")
    finally:
        for name in reversed(created):
            subprocess.run(["docker", "stop", "--time", "5", name],
                           capture_output=True)
            subprocess.run(["docker", "rm", name], capture_output=True)


if __name__ == "__main__":
    main()
