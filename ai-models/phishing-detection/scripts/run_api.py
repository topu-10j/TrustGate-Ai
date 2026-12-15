"""Run Phishing Detection internal inference API."""

from __future__ import annotations

import os
import sys
from pathlib import Path
import uvicorn

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from phishing_detection.api.app import create_app


def main() -> None:
    host = os.environ.get("PHISHING_API_HOST", "127.0.0.1")
    port = int(os.environ.get("PHISHING_API_PORT", "8001"))
    app = create_app(artifact_dir=ROOT / os.environ.get("PHISHING_MODEL_ARTIFACT_DIR", "artifacts"))
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    main()
