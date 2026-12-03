from fastapi import FastAPI
from pydantic import BaseModel
import joblib
import os

app = FastAPI(title="DLP Security Model API")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "dlp_model.pkl")
VECTORIZER_PATH = os.path.join(BASE_DIR, "models", "dlp_vectorizer.pkl")

model = joblib.load(MODEL_PATH)
vectorizer = joblib.load(VECTORIZER_PATH)

class DLPRequest(BaseModel):
    text: str

@app.post("/predict/dlp")
def predict_dlp(request: DLPRequest):
    vec = vectorizer.transform([request.text])
    pred = model.predict(vec)[0]
    prob = model.predict_proba(vec)[0][1]
    return {
        "is_sensitive": bool(pred == 1),
        "risk_score": round(float(prob), 4),
        "status": "BLOCK" if pred == 1 else "ALLOW"
    }