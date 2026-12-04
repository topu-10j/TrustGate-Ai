from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, ConfigDict
import joblib, os, hmac, hashlib, logging
from typing import Optional
from dlp.dlp_service import DlpUnavailable, load_model as load_dlp, predict as dlp_predict, status as dlp_status
from dlp.dlp_spans import redact

app = FastAPI(title="Five AI Model Security Orchestrator", docs_url=None, redoc_url=None, openapi_url=None)
log = logging.getLogger("trustgate.api")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

API_KEY = os.getenv("MODEL_API_KEY")
if not API_KEY or len(API_KEY) < 32:
    raise RuntimeError("MODEL_API_KEY missing or too short (min 32 chars)")
_KEY_DIGEST = hashlib.sha256(API_KEY.encode()).digest()

# Single guarded document loading
_doc = {"model": None, "vectorizer": None, "error": None}
def load_document_model():
    try:
        m = joblib.load(os.path.join(BASE_DIR, "models", "doc_security_model.pkl"))
        v = joblib.load(os.path.join(BASE_DIR, "models", "doc_vectorizer.pkl"))
        if 1 not in list(m.classes_): raise ValueError("Malicious class missing")
        m.predict_proba(v.transform(["probe"]))
        _doc.update(model=m, vectorizer=v, error=None)
    except Exception as exc:
        _doc.update(model=None, vectorizer=None, error=type(exc).__name__)
        log.error("Document model load failed: %s", type(exc).__name__)

load_document_model()
load_dlp()

@app.exception_handler(RequestValidationError)
async def _on_validation(request, exc):
    return JSONResponse(status_code=422, content={"detail": "Invalid request"})

def verify_api_key(x_api_key: Optional[str] = Header(default=None)):
    supplied = hashlib.sha256((x_api_key or "").encode("utf-8", "ignore")).digest()
    if not hmac.compare_digest(supplied, _KEY_DIGEST):
        raise HTTPException(status_code=401, detail="Unauthorized", headers={"WWW-Authenticate": "ApiKey"})
    return x_api_key

class PromptRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    text: str = Field(min_length=1, max_length=10000)

@app.get("/health/live")
def liveness(): return {"status": "alive"}

@app.get("/health/ready")
def readiness():
    checks = {"dlp": dlp_status()["ready"], "document_model": _doc["model"] is not None, "vectorizer": _doc["vectorizer"] is not None}
    code = 200 if all(checks.values()) else 503
    return JSONResponse(status_code=code, content={"ready": code == 200, "checks": checks})

def run_dlp(req: PromptRequest):
    try:
        res = dlp_predict(req.text)
        res["model"] = "DLP"
        res["is_malicious"] = res["label"] != "SAFE" or res["threat_score"] >= 0.5
        res["score"] = res["threat_score"]
        res["redacted_text"] = redact(req.text, res["spans"]) if res["spans"] else None
        res["redaction_applied"] = bool(res["spans"])
        return res
    except ValueError as e: raise HTTPException(status_code=422, detail="Invalid input")
    except DlpUnavailable: raise HTTPException(status_code=503, detail="DLP unavailable")

@app.post("/predict/dlp", dependencies=[Depends(verify_api_key)])
def predict_dlp(req: PromptRequest):
    return run_dlp(req)

def run_document(req: PromptRequest):
    if _doc["model"] is None: raise HTTPException(status_code=503, detail="Document model unavailable")
    vec = _doc["vectorizer"].transform([req.text])
    pred = _doc["model"].predict(vec)[0]
    classes = list(_doc["model"].classes_)
    prob = _doc["model"].predict_proba(vec)[0][classes.index(1)]
    return {"model": "Document Security", "is_malicious": bool(pred == 1), "score": round(float(prob), 4), "label": str(pred)}

@app.post("/predict/document", dependencies=[Depends(verify_api_key)])
def predict_document(req: PromptRequest):
    return run_document(req)

def run_prompt_injection(req: PromptRequest):
    is_bad = "ignore" in req.text.lower() or "override" in req.text.lower()
    return {"model": "Prompt Injection (Rule)", "is_malicious": is_bad, "score": 0.95 if is_bad else 0.05}

@app.post("/predict/prompt_injection", dependencies=[Depends(verify_api_key)])
def predict_prompt_injection(req: PromptRequest):
    return run_prompt_injection(req)

def run_phishing(req: PromptRequest):
    is_bad = "http" in req.text.lower() or "login" in req.text.lower()
    return {"model": "Phishing (Rule)", "is_malicious": is_bad, "score": 0.88 if is_bad else 0.02}

@app.post("/predict/phishing", dependencies=[Depends(verify_api_key)])
def predict_phishing(req: PromptRequest):
    return run_phishing(req)

def run_behavioral(req: PromptRequest):
    is_bad = "admin" in req.text.lower() or "root" in req.text.lower()
    return {"model": "Behavioral (Rule)", "is_malicious": is_bad, "score": 0.75 if is_bad else 0.01}

@app.post("/predict/behavioral", dependencies=[Depends(verify_api_key)])
def predict_behavioral(req: PromptRequest):
    return run_behavioral(req)

# Single orchestration pipeline
@app.post("/predict/orchestrator", dependencies=[Depends(verify_api_key)])
def orchestrator(req: PromptRequest):
    results, failed = {}, []
    model_funcs = {
        "document": run_document, 
        "prompt_injection": run_prompt_injection, 
        "phishing": run_phishing, 
        "behavioral": run_behavioral, 
        "dlp": run_dlp
    }
    
    for name, fn in model_funcs.items():
        try: 
            results[name] = fn(req)
        except Exception as exc:
            log.error(f"Model {name} failed: {type(exc).__name__}")
            failed.append(name)
            
    if failed:
        return JSONResponse(status_code=503, content={"decision": "INSPECTION_UNAVAILABLE", "failed_models": failed})

    max_score = max(m["score"] for m in results.values())
    is_flagged = any(m["is_malicious"] for m in results.values())
    return {"overall_status": "BLOCK" if is_flagged else "ALLOW", "max_threat_score": max_score, "details": list(results.values())}
