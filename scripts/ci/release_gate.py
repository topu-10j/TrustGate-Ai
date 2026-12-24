"""Require reviewed acceptance evidence before designating a release candidate."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REQUIRED = {
    "grounded_rag", "general_chat_provider", "security_detection",
    "external_integrations", "production_tls_rotation", "backup_restore",
}
document = json.loads((ROOT / "deploy/release-gates.json").read_text())
if set(document) != REQUIRED:
    raise ValueError("Release evidence must cover every required acceptance area")
blocked = []
for name, evidence in document.items():
    if evidence.get("status") != "PASS" or not evidence.get("reviewer") or not evidence.get("evidence"):
        blocked.append(name)
if blocked:
    print("BLOCKED release acceptance: " + ", ".join(sorted(blocked)))
    raise SystemExit(1)
print("PASS recorded release acceptance; operator deployment preflight still required")
