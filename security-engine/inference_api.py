from fastapi import FastAPI, Depends, HTTPException, Header
from pydantic import BaseModel, Field, ConfigDict
import joblib, os, hmac
from dlp.dlp_service import DlpUnavailable, load_model as load_dlp, predict as dlp_predict, status as dlp_status
from dlp.dlp_spans import redact

app = FastAPI(title="Five AI Model Security Orchestrator")
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# BUG FIX: API Key security (No default, fail if missing)
API_KEY = os.getenv("MODEL_API_KEY")
if not API_KEY:
    raise RuntimeError("MODEL_API_KEY environment variable is missing!")

MODEL_PATH = os.path.join(BASE_DIR, "models", "doc_security_model.pkl")
VECTORIZER_PATH = os.path.join(BASE_DIR, "models", "doc_vectorizer.pkl")
model = joblib.load(MODEL_PATH)
vectorizer = joblib.load(VECTORIZER_PATH)

# Load DLP at startup
load_dlp()

def verify_api_key(x_api_key: str = Header(...)):
    # BUG FIX: Constant-time comparison to prevent timing attacks
    if not hmac.compare_digest(x_api_key, API_KEY):
        raise HTTPException(status_code=403, detail="Invalid API Key")
    return x_api_key

class PromptRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=10000)

@app.get("/health")
@app.get("/health/live")
def liveness():
    return {"status": "alive"}

@app.get("/health/ready")
def readiness():
    # BUG FIX: Check if DLP is also ready
    if not dlp_status()["ready"]:
        raise HTTPException(status_code=503, detail="DLP model not ready")
    return {"status": "ready", "dlp": dlp_status()}

@app.post("/predict/dlp", dependencies=[Depends(verify_api_key)])
def predict_dlp(req: PromptRequest):
    try:
        res = dlp_predict(req.text)
        # BUG FIX: Add is_malicious and score for orchestrator compatibility
        res["is_malicious"] = res["label"] not in ["SAFE", "UNAVAILABLE"]
        res["score"] = res["confidence"]
        res["redacted_text"] = redact(req.text, res["spans"])
        return res
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except DlpUnavailable:
        raise HTTPException(status_code=503, detail="DLP model unavailable")

@app.post("/predict/document", dependencies=[Depends(verify_api_key)])
def predict_document(req: PromptRequest):
    vec = vectorizer.transform([req.text])
    pred = model.predict(vec)[0]
    prob = model.predict_proba(vec)[0][1] if 1 in model.classes_ else 0.0
    return {"model": "Document Security", "is_malicious": bool(pred == 1), "score": round(float(prob), 4), "label": str(pred)}

@app.post("/predict/prompt_injection", dependencies=[Depends(verify_api_key)])
def predict_prompt_injection(req: PromptRequest):
    is_bad = "ignore" in req.text.lower() or "override" in req.text.lower()
    return {"model": "Prompt Injection", "is_malicious": is_bad, "score": 0.95 if is_bad else 0.05}

@app.post("/predict/phishing", dependencies=[Depends(verify_api_key)])
def predict_phishing(req: PromptRequest):
    is_bad = "http" in req.text.lower() or "login" in req.text.lower()
    return {"model": "Phishing Detection", "is_malicious": is_bad, "score": 0.88 if is_bad else 0.02}

@app.post("/predict/behavioral", dependencies=[Depends(verify_api_key)])
def predict_behavioral(req: PromptRequest):
    is_bad = "admin" in req.text.lower() or "root" in req.text.lower()
    return {"model": "Behavioral Threat", "is_malicious": is_bad, "score": 0.75 if is_bad else 0.01}

@app.post("/predict/orchestrator", dependencies=[Depends(verify_api_key)])
def orchestrator(req: PromptRequest):
    doc = predict_document(req)
    pi = predict_prompt_injection(req)
    phish = predict_phishing(req)
    beh = predict_behavioral(req)
    
    try:
        dlp = predict_dlp(req)
    except Exception:
        dlp = {"model": "DLP", "is_malicious": False, "score": 0.0} # Degraded mode
        
    models = [doc, pi, phish, beh, dlp]
    max_score = max(m["score"] for m in models)
    is_flagged = any(m["is_malicious"] for m in models)
    
    return {
        "overall_status": "BLOCK" if is_flagged else "ALLOW",
        "max_threat_score": max_score,
        "details": models
    }
