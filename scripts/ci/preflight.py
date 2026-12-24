"""Read-only deployment checks using an operator-supplied Compose environment."""
import json
import base64
import os
from pathlib import Path
import re
import subprocess
import sys
import stat

ROOT = Path(__file__).resolve().parents[2]


def main():
    if len(sys.argv) != 2 or not re.fullmatch(r"trustgate-[a-z0-9-]{3,50}", sys.argv[1]):
        raise ValueError("Provide an explicit trustgate- project name")
    if not os.environ.get("DLP_MODEL_SHA256") or not os.environ.get("DOC_MODEL_SHA256"):
        raise ValueError("Provide approved deployment artifact pins")
    expected = json.loads(Path(__file__).with_name("model-artifacts.json").read_text())
    for variable, name in (("DLP_MODEL_SHA256", "dlp_model.joblib"), ("DOC_MODEL_SHA256", "doc_model.joblib")):
        if os.environ[variable] != expected["security-engine/dlp/models/" + name]:
            raise ValueError("Deployment model pin differs from the approved manifest")
    result = subprocess.run(
        ["docker", "compose", "-p", sys.argv[1], "-f", "docker-compose.staging.yml", "config", "--format", "json"],
        cwd=ROOT, capture_output=True, check=True,
    )
    config = json.loads(result.stdout)
    backend = config["services"]["backend"]["environment"]
    if (backend.get("NODE_ENV") != "production" or backend.get("TRUSTGATE_COMBINED_AI") != "1"
            or backend.get("PGSSLMODE") != "verify-full" or backend.get("TRUSTGATE_PASSWORD_POLICY") != "strong"):
        raise ValueError("Production security configuration is incomplete")
    postgres = config["services"].get("postgres", {}).get("environment", {})
    threat_intel = config["services"].get("threat-intel", {}).get("environment", {})
    if not postgres or not threat_intel:
        raise ValueError("PostgreSQL and Threat Intelligence services must be present")
    passwords = [backend.get("PGPASSWORD"), postgres.get("POSTGRES_PASSWORD"),
                 threat_intel.get("PGPASSWORD")]
    if any(not value for value in passwords) or len(set(passwords)) != len(passwords):
        raise ValueError("Database roles require distinct credentials")
    try:
        if len(base64.b64decode(backend.get("TRUSTGATE_MFA_KEY", ""), validate=True)) != 32:
            raise ValueError("Invalid MFA key")
    except (ValueError, TypeError):
        raise ValueError("Invalid MFA key") from None
    for model in ("INJECTION", "DLP", "DOCUMENT_RAG", "PHISHING", "BEHAVIORAL"):
        if not backend.get(f"TRUSTGATE_MODEL_{model}_URL", "").startswith("https://"):
            raise ValueError("Private model endpoints require HTTPS")
    for name, service in config["services"].items():
        for mount in service.get("volumes", []):
            if mount["type"] == "bind" and not Path(mount["source"]).exists():
                raise ValueError(f"Missing bind mount for {name}")
            if mount["type"] == "bind" and mount["target"] == "/etc/nginx/certs":
                if not all((Path(mount["source"]) / filename).is_file() for filename in ("staging.crt", "staging.key")):
                    raise ValueError("Frontend TLS material is incomplete")
            if mount["type"] == "bind" and any(part in mount["target"] for part in ("secret", "tls", "trust")):
                source = Path(mount["source"])
                if not mount.get("read_only"):
                    raise ValueError("Sensitive bind mount must be read-only")
                if source.is_file() and source.stat().st_size == 0:
                    raise ValueError("Empty credential or certificate file")
                if os.name != "nt" and source.is_file() and source.name.endswith(".key"):
                    if stat.S_IMODE(source.stat().st_mode) & 0o077:
                        raise ValueError("Private key permits group or other access")
        if name != "frontend" and service.get("ports"):
            raise ValueError("A private service publishes a port")
    info = subprocess.check_output(["docker", "info", "--format", "{{.OSType}}"], text=True).strip()
    if info != "linux":
        raise ValueError("A Linux Docker engine is required")
    print("PASS read-only deployment preflight; live identity, certificate and application acceptance still required")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, subprocess.SubprocessError):
        print("FAIL deployment preflight; verify pins, required mounts, Compose environment and Linux engine", file=sys.stderr)
        raise SystemExit(1)
