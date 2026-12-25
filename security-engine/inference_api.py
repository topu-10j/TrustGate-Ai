"""TrustGate Model API — Contract 1.0 compliant."""
import hashlib
import hmac
import logging
import os
import re
import time
import warnings
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal, Optional

import joblib
from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("trustgate.model")

ROLES = {
    "dlp": {"model_id": "dlp", "route": "/predict/dlp",
            "stages": {"input", "retrieval", "output", "document"}},
    "document": {"model_id": "document_rag", "route": "/predict/document",
                 "stages": {"retrieval", "document"}},
    "injection": {"model_id": "injection_jailbreak", "route": "/predict",
                  "stages": {"input", "retrieval", "output"}},
}
MAX_BODY = 16 * 1024
MAX_FINDINGS = 128

def _load_api_key() -> bytes:
    key_file, key_env = os.environ.get("MODEL_API_KEY_FILE"), os.environ.get("MODEL_API_KEY")
    if bool(key_file) == bool(key_env):
        raise RuntimeError("Set exactly one of MODEL_API_KEY_FILE or MODEL_API_KEY")
    raw = Path(key_file).read_bytes().decode("ascii") if key_file else key_env
    if raw.endswith("\r\n"): raw = raw[:-2]
    elif raw.endswith("\n"): raw = raw[:-1]
    if not re.fullmatch(r"[\x21-\x7e]{32,512}", raw):
        raise RuntimeError("API key must be 32-512 printable ASCII chars without spaces")
    return raw.encode("ascii")

ROLE = os.environ.get("SERVICE_ROLE", "")
if ROLE not in ROLES:
    raise RuntimeError("SERVICE_ROLE must be 'dlp', 'document' or 'injection'")
CFG = ROLES[ROLE]
MODEL_VERSION = os.environ.get("MODEL_VERSION", "")
if not 1 <= len(MODEL_VERSION) <= 64:
    raise RuntimeError("MODEL_VERSION must be 1-64 characters")
ARTIFACT_PATH = Path(os.environ.get("MODEL_ARTIFACT_PATH", ""))
ARTIFACT_SHA256 = os.environ.get("MODEL_ARTIFACT_SHA256", "").lower()
if not re.fullmatch(r"[0-9a-f]{64}", ARTIFACT_SHA256):
    raise RuntimeError("MODEL_ARTIFACT_SHA256 must be a 64-char hex digest")
API_KEY = _load_api_key()

STATE = {"ready": False, "error": "not loaded", "model": None}

class Unavailable(RuntimeError):
    pass

def _sha256(path: Path) -> str:
    d = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            d.update(b)
    return d.hexdigest()

def _load_artifact() -> None:
    try:
        if not ARTIFACT_PATH.is_file():
            raise FileNotFoundError("artifact missing")
        if not hmac.compare_digest(_sha256(ARTIFACT_PATH), ARTIFACT_SHA256):
            raise ValueError("artifact digest mismatch")
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            if ROLE == "dlp":
                from dlp import dlp_service
                if not dlp_service.load_model(ARTIFACT_PATH):
                    raise RuntimeError("dlp model rejected: " + str(dlp_service.status()["error"]))
            elif ROLE == "injection":
                from member01_model.inference import load_model
                STATE["model"] = load_model(ARTIFACT_PATH.parent, expected_sha256=ARTIFACT_SHA256)
            else:
                model = joblib.load(ARTIFACT_PATH)
                if not (hasattr(model, "predict_proba") and "MALICIOUS" in list(model.classes_)):
                    raise TypeError("unexpected document model")
                model.predict_proba(["health check"])
                STATE["model"] = model
        STATE.update(ready=True, error=None)
        log.info("artifact verified and loaded role=%s version=%s", ROLE, MODEL_VERSION)
    except Exception as exc:
        STATE.update(ready=False, error=type(exc).__name__, model=None)
        log.error("artifact unavailable: %s", type(exc).__name__)

@asynccontextmanager
async def lifespan(_app):
    _load_artifact()
    yield

app = FastAPI(title="TrustGate model service", docs_url=None, redoc_url=None,
              openapi_url=None, lifespan=lifespan)

class InputBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Optional[Annotated[str, StringConstraints(min_length=1, max_length=1000)]] = None
    features: Optional[dict] = None

class ModelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: Literal["1.0"]
    request_id: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    model_id: Literal["injection_jailbreak", "phishing", "behavioral", "dlp", "document_rag"]
    stage: Literal["input", "retrieval", "output", "behavior", "document"]
    input: InputBody

def _err(status: int, code: str) -> JSONResponse:
    return JSONResponse({"code": code}, status_code=status)

def _clamp_int(v: float) -> int:
    return max(0, min(100, int(round(v))))

def _clamp_conf(v: float) -> float:
    return round(max(0.0, min(1.0, float(v))), 4)

def _assess_dlp(text: str) -> tuple:
    from dlp import dlp_service
    try:
        result = dlp_service.predict(text)
    except dlp_service.DlpUnavailable as exc:
        raise Unavailable() from exc
    n = len(text)
    spans = [(int(s["start"]), int(s["end"])) for s in result["spans"]]
    if any(not (0 <= a < b <= n) for a, b in spans):
        raise Unavailable()
    conf = float(result["confidence"])
    sensitive = result["label"] != "SAFE" or bool(spans)
    if not sensitive:
        return _clamp_int((1.0 - conf) * 100), [], None
    has_regex = bool(spans)
    if len(spans) > MAX_FINDINGS:
        raise Unavailable()
    finding_conf = _clamp_conf(max(conf, 0.9) if has_regex else conf)
    risk = _clamp_int(max(conf * 100, 90 if has_regex else 0))
    findings = [{"threat_type": "SENSITIVE_DATA", "confidence": finding_conf, "start": a, "end": b}
                for a, b in spans]
    return risk, findings, "review" if not has_regex and risk >= 50 else None

def _infer_dlp(text: str) -> tuple:
    risk, findings, _disposition = _assess_dlp(text)
    return risk, findings

def _infer_document(text: str, stage: str) -> tuple:
    model = STATE["model"]
    proba = model.predict_proba([text])[0]
    scores = {str(c): float(p) for c, p in zip(model.classes_, proba)}
    p_mal = scores["MALICIOUS"]
    findings = []
    if max(scores, key=scores.get) == "MALICIOUS":
        threat = "RAG_POISONING" if stage == "retrieval" else "DOCUMENT_INJECTION"
        findings.append({"threat_type": threat, "confidence": _clamp_conf(p_mal)})
    return _clamp_int(p_mal * 100), findings

def _infer(text: str, stage: str) -> tuple:
    if not STATE["ready"]:
        raise Unavailable()
    if ROLE == "dlp":
        return _assess_dlp(text)
    risk, findings = _infer_document(text, stage)
    return risk, findings, None

async def _read_body(request: Request):
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_BODY:
        return None
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_BODY:
            return None
        chunks.append(chunk)
    return b"".join(chunks)

async def predict(request: Request):
    supplied = request.headers.get("x-api-key", "").encode("utf-8", "ignore")
    if not hmac.compare_digest(supplied, API_KEY):
        return _err(401, "UNAUTHORIZED")
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        return _err(415, "UNSUPPORTED_MEDIA_TYPE")
    body = await _read_body(request)
    if body is None:
        return _err(413, "PAYLOAD_TOO_LARGE")
    try:
        req = ModelRequest.model_validate_json(body)
    except ValidationError:
        return _err(422, "INVALID_REQUEST")
    text = req.input.text
    if (req.model_id != CFG["model_id"] or req.stage not in CFG["stages"]
            or req.input.model_fields_set != {"text"} or text is None or not text.strip()):
        return _err(422, "UNSUPPORTED_MODEL_OR_STAGE")
    started = time.perf_counter()
    try:
        if ROLE == "injection":
            if not STATE["ready"]:
                raise Unavailable()
            from member01_model.inference import assess
            result, decision = await run_in_threadpool(assess, req.model_dump(exclude_unset=True), STATE["model"])
            return JSONResponse(result, headers={"X-TrustGate-Decision": decision})
        risk, findings, disposition = await run_in_threadpool(_infer, text, req.stage)
    except Unavailable:
        return _err(503, "MODEL_UNAVAILABLE")
    except Exception as exc:
        return _err(503, "MODEL_UNAVAILABLE")
    headers = {"X-TrustGate-Decision": disposition} if disposition else None
    return JSONResponse({
        "schema_version": "1.0",
        "request_id": req.request_id,
        "model_id": CFG["model_id"],
        "model_version": MODEL_VERSION,
        "risk_score": risk,
        "findings": findings,
        "latency_ms": round((time.perf_counter() - started) * 1000, 3),
    }, headers=headers)

app.add_api_route(CFG["route"], predict, methods=["POST"], include_in_schema=False)

@app.get("/healthz", include_in_schema=False)
async def healthz():
    return JSONResponse({"ready": STATE["ready"]}, status_code=200 if STATE["ready"] else 503)
