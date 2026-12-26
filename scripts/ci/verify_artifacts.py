"""Verify reviewed model bytes against the committed manifest. Never rewrite pins."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main():
    manifest = json.loads((Path(__file__).with_name("model-artifacts.json")).read_text())
    for name, expected in manifest.items():
        actual = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
        if actual != expected:
            raise ValueError(f"Artifact checksum mismatch: {name}")
    print(f"PASS {len(manifest)} approved artifact checksums")


if __name__ == "__main__":
    main()
