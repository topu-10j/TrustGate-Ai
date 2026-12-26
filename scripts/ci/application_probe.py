"""Run the existing application harness against a new disposable PostgreSQL."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]
IMAGE = os.environ.get("TRUSTGATE_PG_IMAGE") or json.loads(Path(__file__).with_name("scanners.json").read_text())["postgres"]
name = "trustgate-ci-application-" + uuid4().hex[:12]
created = False
try:
    subprocess.run([
        "docker", "run", "-d", "--name", name, "--publish", "127.0.0.1::5432",
        "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_USER=trustgate_verify",
        "-e", "POSTGRES_PASSWORD=disposable", "-e", "POSTGRES_DB=postgres", IMAGE,
    ], check=True, capture_output=True)
    created = True
    for attempt in range(60):
        result = subprocess.run(["docker", "exec", name, "pg_isready", "-U", "trustgate_verify"],
                                capture_output=True)
        if result.returncode == 0:
            break
        time.sleep(1)
    else:
        raise RuntimeError("Disposable database did not become ready")
    address = subprocess.check_output(["docker", "port", name, "5432/tcp"], text=True).strip()
    if not address.startswith("127.0.0.1:"):
        raise ValueError("Verification database is not loopback-only")
    subprocess.run(["node", "docs/security/verify-local-security.mjs"], cwd=ROOT, check=True,
                   env={**os.environ, "TRUSTGATE_PYTHON": sys.executable,
                        "TRUSTGATE_VERIFY_PGPORT": address.rsplit(":", 1)[1]})
finally:
    if created:
        subprocess.run(["docker", "stop", "--time", "5", name], check=True, capture_output=True)
        subprocess.run(["docker", "rm", name], check=True, capture_output=True)
