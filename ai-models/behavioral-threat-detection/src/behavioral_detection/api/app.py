"""FastAPI app factory for behavioral threat detection."""

from __future__ import annotations

import os
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from behavioral_detection.api.routes import build_router
from behavioral_detection.inference.service import BehavioralInferenceService

PACKAGE_ROOT = Path(__file__).resolve().parents[3]


def create_app(
    artifact_dir: str | Path | None = None,
    contracts_dir: str | Path | None = None,
) -> FastAPI:
    art_dir = Path(artifact_dir) if artifact_dir else Path(
        os.environ.get("BEHAVIORAL_MODEL_ARTIFACT_DIR", str(PACKAGE_ROOT / "artifacts"))
    )
    service = BehavioralInferenceService(artifact_dir=art_dir, contracts_dir=contracts_dir)
    app = FastAPI(title="TrustGate AI — Behavioral Threat Detection Service", version="1.0.0")

    cors_raw = os.environ.get("BEHAVIORAL_CORS_ORIGINS", "").strip()
    if cors_raw:
        origins = [o.strip() for o in cors_raw.split(",") if o.strip()]
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["Content-Type"],
        )

    app.include_router(build_router(service))
    app.state.service = service
    return app
