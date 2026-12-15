"""Run Phishing Detection internal inference API with optional TLS."""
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
    ssl_keyfile = os.environ.get("SSL_KEYFILE")
    ssl_certfile = os.environ.get("SSL_CERTFILE")
    app = create_app(artifact_dir=ROOT / os.environ.get("PHISHING_MODEL_ARTIFACT_DIR", "artifacts"))
    kwargs = {"host": host, "port": port}
    if ssl_keyfile and ssl_certfile:
        kwargs["ssl_keyfile"] = ssl_keyfile
        kwargs["ssl_certfile"] = ssl_certfile
    uvicorn.run(app, **kwargs)


if __name__ == "__main__":
    main()
