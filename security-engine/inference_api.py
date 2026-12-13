from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, ConfigDict
import joblib, os, hmac, hashlib, logging, time, uuid
from typing import Optional

app = FastAPI(title="TrustGate Model API", docs_url=None, redoc_url=None, openapi_url=None)
log = logging.getLogger("trustgate.api")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

API_KEY = os.getenv("MODEL_API_KEY")
if not API_KEY or len(API_KEY) < 32:
    raise RuntimeError("MODEL_API_KEY missing or too short (min 32 chars)")
_KEY_DIGEST = hashlib.sha256(API_KEY.encode()).digest()

try:
    from dlp.dlp_service import load_model as load_dlp, predict as dlp_predict, status as dlp_status
    load_dlp()
    DLP_READY = True
except Exception as e:
    log.error(f"DLP load failed: {e}")
    DLP_READY = False
    dlp_status = lambda: {"ready": False}

_doc = {"model": None, "vectorizer": None, "error": None}

class _PassThrough:
    """Used when doc_model.joblib is a Pipeline that vectorizes internally."""
    def transform(self, X):
        return X

def load_document_model():
    try:
        m_path = os.path.join(BASE_DIR, "dlp", "models", "doc_model.joblib")
        v_path = os.path.join(BASE_DIR, "dlp", "models", "doc_vectorizer.pkl")
        if not os.path.exists(m_path):
            m_path = os.path.join(BASE_DIR, "models", "doc_security_model.pkl")
        if not os.path.exists(v_path):
            v_path = os.path.join(BASE_DIR, "models", "doc_vectorizer.pkl")
        
        m = joblib.load(m_path)
        v = _PassThrough() if hasattr(m, "steps") else joblib.load(v_path)
        
        classes = [str(c).upper() for c in m.classes_]
        if "MALICIOUS" not in classes:
            raise ValueError(f"Malicious class missing. Found classes: {m.classes_}")
        
        m.predict_proba(v.transform(["probe"]))
        _doc.update(model=m, vectorizer=v, error=None)
        log.info(f"Document model loaded. Classes: {m.classes_}")
    except Exception as exc:
        _doc.update(model=None, vectorizer=None, error=str(exc))
        log.error(f"Document model load failed: {exc}")

load_document_model()

@app.exception_handler(RequestValidationError)
async def _on_validation(request, exc):
    return JSONResponse(status_code=422, content={"detail": "Invalid request"})

def verify_api_key(x_api_key: Optional[str] = Header(default=None)):
    supplied = hashlib.sha256((x_api_key or "").encode("utf-8", "ignore")).digest()
    if not hmac.compare_digest(supplied, _KEY_DIGEST):
        raise HTTPException(status_code=401, detail="Unauthorized", headers={"WWW-Authenticate": "ApiKey"})
    return x_api_key

class ModelRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    text: str = Field(min_length=1, max_length=10000)
    request_id: str = Field(default_factory=lambda: uuid.uuid4().hex)

@app.get("/health/live")
def liveness(): return {"status": "alive"}

@app.get("/health/ready")
def readiness():
    checks = {"dlp": dlp_status()["ready"], "document_model": _doc["model"] is not None, "vectorizer": _doc["vectorizer"] is not None}
    code = 200 if all(checks.values()) else 503
    return JSONResponse(status_code=code, content={"ready": code == 200, "checks": checks, "doc_error": _doc["error"]})

@app.post("/predict/dlp", dependencies=[Depends(verify_api_key)])
def predict_dlp(req: ModelRequest):
    if not DLP_READY: raise HTTPException(status_code=503, detail="DLP model unavailable")
    start = time.time()
    res = dlp_predict(req.text)
    res["model_id"] = "dlp"
    res["risk_score"] = res.get("threat_score", 0.0)
    res["findings"] = res.get("spans", [])
    res["latency_ms"] = round((time.time() - start) * 1000, 2)
    return res

@app.post("/predict/document", dependencies=[Depends(verify_api_key)])
def predict_document(req: ModelRequest):
    if _doc["model"] is None: raise HTTPException(status_code=503, detail="Document model unavailable")
    start = time.time()
    vec = _doc["vectorizer"].transform([req.text])
    pred = _doc["model"].predict(vec)[0]
    classes = list(_doc["model"].classes_)
    
    malicious_idx = None
    for i, c in enumerate(classes):
        if str(c).upper() == "MALICIOUS":
            malicious_idx = i
            break
    if malicious_idx is None:
        raise HTTPException(status_code=503, detail="Malicious class not found")
    
    prob = _doc["model"].predict_proba(vec)[0][malicious_idx]
    return {
        "schema_version": "1.0",
        "request_id": req.request_id,
        "model_id": "document_rag",
        "model_version": "1.0.0",
        "risk_score": round(float(prob), 4),
        "findings": [{"label": str(pred)}],
        "latency_ms": round((time.time() - start) * 1000, 2)
    }
