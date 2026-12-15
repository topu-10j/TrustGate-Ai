# Model Card — TrustGate Phishing Detection (`phishing-mlp-1.0.0`)

- **Owner:** Member 02 (Tasks 10–13)
- **Model ID:** `phishing`
- **Architecture:** Custom 3-layer MLP (`86 -> 64 (ReLU) -> 32 (ReLU) -> 1 (Sigmoid)`), implemented from scratch in NumPy (`ai-models/phishing-detection/src/phishing_detection/models/architecture.py`).
- **Initialization & Training:** He normal / Xavier normal random initialization (`seed=42`), zero pretrained security weights, zero external API calls, trained with mini-batch Adam and L2 regularization (`0.0005`).
- **Intended Use:** Internal `POST /v1/predict` service called by TrustGate AI backend/orchestrator on `input`, `retrieval`, `output`, and `document` text stages.
- **Limitations:** Trained on 2,400 synthetic offline-generated messages/URLs; synthetic metrics must not be interpreted as real-world zero-day phishing detection guarantees. Requires continuous retraining on authorized production/curated datasets before live deployment.
