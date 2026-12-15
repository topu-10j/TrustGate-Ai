# Implementation Plan — Phishing Detection AI (Tasks 10–13)

## Architecture Choice (Task 11)
- **Model:** Custom 3-layer Neural Network (Input `86` → Dense `64` ReLU + Dropout/L2 → Dense `32` ReLU → Output `1` Sigmoid) implemented from scratch in **NumPy** (`phishing_detection.models.architecture`), trained from **He/Xavier random initialization** with Adam optimizer and binary cross-entropy loss.
- **Why:** Fast (`< 1 ms` CPU inference), deterministic, zero external security weights, zero third-party APIs, full transparency over weights/initialization/gradients, and compact artifact size (`.npz` + `.json`).

## Pipeline Steps
1. **Task 10 (`prepare_data.py`):** Generate synthetic domain-tagged corpus → validate/clean/deduplicate → domain-disjoint split (`train`/`val`/`test`) → save processed JSONL + split manifest.
2. **Task 11 & 12 (`train_model.py`, `evaluate_model.py`):** Fit standardization scaler on `train` only → train custom NumPy MLP from random initialization → tune decision threshold on `val` → evaluate on held-out `test` (Precision, Recall, F1, FPR, FNR, Confusion Matrix, ROC-AUC, PR-AUC, calibration bins, p50/p95 latency) → save artifacts & reports.
3. **Task 13 (`run_api.py`, `api/app.py`):** FastAPI service exposing `GET /health` and `POST /v1/predict` strictly validated against `contracts/model-request.schema.json` and `contracts/model-response.schema.json`, returning `PHISHING` finding + URL character span `(start, end)` when detected and a URL span is present.
