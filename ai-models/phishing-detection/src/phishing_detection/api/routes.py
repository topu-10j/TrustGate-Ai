"""API route handlers for GET /health and POST /v1/predict."""

from __future__ import annotations

import hmac
import os
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from phishing_detection.inference.service import (
    ContractValidationError,
    ModelUnavailableError,
    PhishingInferenceService,
)


def _configured_api_key() -> str | None:
    key_file = os.environ.get("MODEL_API_KEY_FILE", "").strip()
    if key_file:
        try:
            return Path(key_file).read_text(encoding="utf-8").strip() or None
        except (OSError, UnicodeError):
            return None
    return os.environ.get("MODEL_API_KEY", "").strip()


def build_router(service: PhishingInferenceService) -> APIRouter:
    router = APIRouter()

    @router.get("/health")
    @router.get("/health/ready")
    def health() -> JSONResponse:
        info = service.health()
        status = 200 if info["ok"] else 503
        return JSONResponse(status_code=status, content=info)

    @router.post("/v1/predict")
    async def predict(request: Request) -> JSONResponse:
        expected_key = _configured_api_key()
        if expected_key is None:
            return JSONResponse(status_code=503, content={"code": "MODEL_AUTH_UNAVAILABLE"})
        if expected_key:
            provided = (request.headers.get("x-api-key") or "").strip()
            if not provided or not hmac.compare_digest(provided.encode(), expected_key.encode()):
                return JSONResponse(
                    status_code=401,
                    content={"code": "UNAUTHORIZED", "message": "Invalid or missing model API key."},
                )
        try:
            body = await request.json()
        except Exception:
            return JSONResponse(
                status_code=400,
                content={"code": "INVALID_JSON", "message": "Request body must be valid JSON."},
            )
        try:
            result = service.predict(body)
            return JSONResponse(status_code=200, content=result)
        except ContractValidationError:
            return JSONResponse(
                status_code=400,
                content={"code": "INVALID_REQUEST", "message": "Request failed model contract validation."},
            )
        except ModelUnavailableError:
            return JSONResponse(
                status_code=503,
                content={"code": "MODEL_UNAVAILABLE", "message": "Phishing model service is unavailable."},
            )
        except Exception:
            return JSONResponse(
                status_code=500,
                content={"code": "INTERNAL_ERROR", "message": "Internal inference failure."},
            )

    return router
