"""Contract-validated phishing inference service."""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from jsonschema import Draft202012Validator, ValidationError

from phishing_detection.models.predictor import PhishingPredictor

ALLOWED_STAGES = frozenset({"input", "retrieval", "output", "document"})


def _find_contracts_dir() -> Path:
    env_dir = os.environ.get("TRUSTGATE_CONTRACTS_DIR")
    if env_dir:
        return Path(env_dir)
    for parent in Path(__file__).resolve().parents:
        candidate = parent / "contracts"
        if (candidate / "model-request.schema.json").is_file():
            return candidate
    raise FileNotFoundError("Shared contracts directory not found")


class ContractValidationError(ValueError):
    """Raised when a request fails schema or stage validation."""


class ModelUnavailableError(RuntimeError):
    """Raised when the trained model artifact is missing or unreadable."""


class PhishingInferenceService:
    def __init__(self, artifact_dir: str | Path, contracts_dir: str | Path | None = None) -> None:
        self.artifact_dir = Path(artifact_dir)
        c_dir = Path(contracts_dir) if contracts_dir else _find_contracts_dir()
        req_schema = json.loads((c_dir / "model-request.schema.json").read_text(encoding="utf-8-sig"))
        res_schema = json.loads((c_dir / "model-response.schema.json").read_text(encoding="utf-8-sig"))
        self._req_validator = Draft202012Validator(req_schema)
        self._res_validator = Draft202012Validator(res_schema)
        self._predictor: PhishingPredictor | None = None
        self._load_error: str | None = None
        self.reload_model()

    def reload_model(self) -> bool:
        try:
            expected_sha = (
                os.environ.get("PHISHING_MODEL_SHA256")
                or os.environ.get("MODEL_ARTIFACT_SHA256")
                or ""
            ).strip().lower()
            model_path = self.artifact_dir / "phishing_model.npz"
            if expected_sha:
                if not model_path.is_file():
                    raise FileNotFoundError("Model artifact missing for checksum verification.")
                actual_sha = hashlib.sha256(model_path.read_bytes()).hexdigest().lower()
                if actual_sha != expected_sha:
                    raise ValueError("Model artifact checksum mismatch.")
            self._predictor = PhishingPredictor.from_artifact_dir(self.artifact_dir)
            self._load_error = None
            return True
        except Exception:
            self._predictor = None
            self._load_error = "MODEL_UNAVAILABLE"
            return False

    def health(self) -> dict[str, object]:
        ready = self._predictor is not None
        return {
            "ok": ready,
            "model_id": "phishing",
            "model_version": self._predictor.model_version if ready else None,
            "schema_version": "1.0",
            "status": "ready" if ready else "unavailable",
        }

    def predict(self, payload: dict[str, object]) -> dict[str, object]:
        if not isinstance(payload, dict):
            raise ContractValidationError("Request body must be a JSON object.")
        try:
            self._req_validator.validate(payload)
        except ValidationError as exc:
            raise ContractValidationError("Request does not match model-request schema.") from exc

        if payload.get("model_id") != "phishing":
            raise ContractValidationError("model_id must be phishing.")
        if payload.get("stage") not in ALLOWED_STAGES:
            raise ContractValidationError("Unsupported processing stage for phishing model.")

        text = payload["input"]["text"]
        if not text.strip():
            raise ContractValidationError("input.text must not be blank.")

        if self._predictor is None:
            raise ModelUnavailableError("Phishing model artifact is unavailable.")

        t0 = time.perf_counter()
        result = self._predictor.predict(text)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)

        response: dict[str, object] = {
            "schema_version": "1.0",
            "request_id": payload["request_id"],
            "model_id": "phishing",
            "model_version": self._predictor.model_version,
            "risk_score": result["risk_score"],
            "findings": result["findings"],
            "latency_ms": latency_ms,
        }
        self._res_validator.validate(response)
        return response
