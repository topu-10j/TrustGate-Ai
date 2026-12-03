from fastapi import FastAPI, Depends, HTTPException, Header
from pydantic import BaseModel, Field, ConfigDict
import joblib
import os
from dlp.dlp_service import DlpUnavailable, load_model as load_dlp, predict as dlp_predict, status as dlp_status

load_dlp()
app = FastAPI(title="Five AI Model Security Orchestrator")

# --- 1. Model Loading ---
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "doc_security_model.pkl")
VECTORIZER_PATH = os.path.join(BASE_DIR, "models", "doc_vectorizer.pkl")
model = joblib.load(MODEL_PATH)
vectorizer = joblib.load(VECTORIZER_PATH)

# --- 2. API Authentication (ChatGPT Review Fix) ---
API_KEY = os.getenv("MODEL_API_KEY", "supersecretkey123")

def verify_api_key(x_api_key: str = Header(...)):
    if x_api_key != API_KEY:
        raise HTTPException(status_code=403, detail="Invalid API Key")
    return x_api_key

# --- 3. Input Validation (ChatGPT Review Fix) ---
class PromptRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    text: str = Field(min_length=1, max_length=10000)

# --- 4. Health Checks (ChatGPT Review Fix) ---
@app.get("/health/live")
def liveness():
    return {"status": "alive"}

@app.get("/health/ready")
def readiness():
    if model is None or vectorizer is None:
        raise HTTPException(status_code=503, detail="Model not ready")
    return {"status": "ready", "service": "Five-Model-Orchestrator"}

# --- 5. Model Endpoints ---

# 1. Member 4's Model (Document Security)
@app.post("/predict/document", dependencies=[Depends(verify_api_key)])
def predict_document(request: PromptRequest):
    vec = vectorizer.transform([request.text])
    prediction = model.predict(vec)[0]
    
    # Bug Fix: Safely get the probability for class 1
    classes = list(model.classes_)
    if 1 not in classes:
        raise ValueError("Malicious class 1 missing")
    class_index = classes.index(1)
    prob = model.predict_proba(vec)[0][class_index]
    
    return {"model": "Document Security (ML)", "is_malicious": bool(prediction == 1), "score": round(float(prob), 4)}

# 2-5. Mock Endpoints for other members' models (Rule-based for now)
@app.post("/predict/prompt_injection", dependencies=[Depends(verify_api_key)])
def predict_prompt_injection(request: PromptRequest):
    is_bad = "ignore" in request.text.lower() or "override" in request.text.lower()
    return {"model": "Prompt Injection (Rule-based)", "is_malicious": is_bad, "score": 0.95 if is_bad else 0.05}

@app.post("/predict/phishing", dependencies=[Depends(verify_api_key)])
def predict_phishing(request: PromptRequest):
    is_bad = "http" in request.text.lower() or "login" in request.text.lower()
    return {"model": "Phishing Detection (Rule-based)", "is_malicious": is_bad, "score": 0.88 if is_bad else 0.02}

@app.post("/predict/behavioral", dependencies=[Depends(verify_api_key)])
def predict_behavioral(request: PromptRequest):
    is_bad = "admin" in request.text.lower() or "root" in request.text.lower()
    return {"model": "Behavioral Threat (Rule-based)", "is_malicious": is_bad, "score": 0.75 if is_bad else 0.01}

@app.post("/predict/dlp", dependencies=[Depends(verify_api_key)])
def predict_dlp(request: PromptRequest):
    try:
        return dlp_predict(request.text)
    except DlpUnavailable:
        raise HTTPException(status_code=503, detail="DLP model unavailable")

@app.post("/predict/orchestrator", dependencies=[Depends(verify_api_key)])
def orchestrator(request: PromptRequest):
    doc = predict_document(request)
    pi = predict_prompt_injection(request)
    phish = predict_phishing(request)
    beh = predict_behavioral(request)
    dlp = predict_dlp(request)
    
    models = [doc, pi, phish, beh, dlp]
    max_score = max(m["score"] for m in models)
    is_flagged = any(m["is_malicious"] for m in models)
    
    return {
        "overall_status": "BLOCK" if is_flagged else "ALLOW",
        "max_threat_score": max_score,
        "details": models
    }