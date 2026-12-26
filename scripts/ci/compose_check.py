"""Render staging with synthetic interpolation values and check security invariants."""
import json
import os
import base64
import secrets
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
manifest = json.loads((Path(__file__).with_name("model-artifacts.json")).read_text())
env = {
    **os.environ,
    **{key: "synthetic-ci-only-" + key for key in (
        "PGADMINPASSWORD", "PGPASSWORD", "PGTHREATINTELPASSWORD",
        "THREAT_INTEL_API_KEY", "TRUSTGATE_RATE_LIMIT_KEY")},
    "TRUSTGATE_MFA_KEY": base64.b64encode(secrets.token_bytes(32)).decode(),
    "DLP_MODEL_SHA256": manifest["security-engine/dlp/models/dlp_model.joblib"],
    "DOC_MODEL_SHA256": manifest["security-engine/dlp/models/doc_model.joblib"],
    "NODE_ENV": "production", "TRUSTGATE_PASSWORD_POLICY": "strong",
    "TRUSTGATE_COMBINED_AI": "1",
}
result = subprocess.run(
    ["docker", "compose", "-p", "trustgate-ci-config", "-f", "docker-compose.staging.yml", "config", "--format", "json"],
    cwd=ROOT, env=env, capture_output=True, check=True,
)
config = json.loads(result.stdout)
services = config["services"]
for name, service in services.items():
    if name != "frontend" and service.get("ports"):
        raise ValueError(f"Private service publishes a host port: {name}")
backend = services["backend"]["environment"]
if backend.get("TRUSTGATE_COMBINED_AI") != "1" or backend.get("PGSSLMODE") != "verify-full":
    raise ValueError("Mandatory model or database TLS configuration missing")
for name in ("dlp-model", "document-model", "injection-model", "phishing-model", "behavioral-model"):
    if not services[name].get("healthcheck"):
        raise ValueError(f"Missing model healthcheck: {name}")
print(f"PASS Compose rendering and security invariants for {len(services)} services")
