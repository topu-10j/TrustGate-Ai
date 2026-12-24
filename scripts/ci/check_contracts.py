"""Validate OpenAPI and CI configuration structure alongside the shared contracts."""
import json
from pathlib import Path
import re

from openapi_spec_validator import validate
import yaml

ROOT = Path(__file__).resolve().parents[2]
validate(json.loads((ROOT / "docs/openapi.json").read_text(encoding="utf-8-sig")))
print("PASS OpenAPI schema validation")
for path in (ROOT / ".github/workflows").glob("*.yml"):
    text = path.read_text()
    document = yaml.safe_load(text)
    if document.get("permissions") != {"contents": "read"}:
        raise ValueError(f"Workflow token permissions must be read-only: {path.name}")
    for action in re.findall(r"uses:\s*([^\s]+)", text):
        if action.startswith("./"):
            continue
        if not re.fullmatch(r"[^@]+@[a-f0-9]{40}", action):
            raise ValueError(f"Unpinned action in {path.name}")
    if "pull_request_target:" in text or "write-all" in text:
        raise ValueError(f"Unsafe workflow configuration in {path.name}")
print("PASS workflow YAML and action pin checks")
tools = json.loads((Path(__file__).with_name("scanners.json")).read_text())
if any(not re.fullmatch(r"[a-z0-9./-]+@sha256:[a-f0-9]{64}", image) for image in tools.values()):
    raise ValueError("CI tool images require immutable digests")
print("PASS scanner and recovery image pins")
