from fastapi import FastAPI
from pydantic import BaseModel
import joblib
import os

app = FastAPI(title="Document Security Model API")

# Dynamically resolve paths to work both locally and inside Docker
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "doc_security_model.pkl")
VECTORIZER_PATH = os.path.join(BASE_DIR, "models", "doc_vectorizer.pkl")

# Load the trained model and vectorizer
model = joblib.load(MODEL_PATH)
vectorizer = joblib.load(VECTORIZER_PATH)

class PromptRequest(BaseModel):
    text: str

@app.get("/health")
def health_check():
    return {"status": "healthy", "service": "doc-security-model"}

@app.post("/predict")
def predict_security_threat(request: PromptRequest):
    # Vectorize input
    vec = vectorizer.transform([request.text])
    
    # Predict
    prediction = model.predict(vec)[0]
    
    # Get probability (optional)
    prob = model.predict_proba(vec)[0][1]
    
    is_malicious = bool(prediction == 1)
    
    return {
        "text": request.text,
        "is_malicious": is_malicious,
        "threat_score": round(float(prob), 4),
        "status": "BLOCK" if is_malicious else "ALLOW"
    }