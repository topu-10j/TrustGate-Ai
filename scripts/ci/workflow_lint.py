"""Validate GitHub workflow semantics using the pinned actionlint image."""
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
image = json.loads(Path(__file__).with_name("scanners.json").read_text())["actionlint"]
subprocess.run([
    "docker", "run", "--rm", "--network", "none",
    "--mount", f"type=bind,source={ROOT.as_posix()},target=/repo,readonly",
    "--workdir", "/repo", image, "-color",
], check=True)
