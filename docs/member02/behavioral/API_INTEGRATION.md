# API Integration Guide — Behavioral Threat Detection Service (Task 17)

- **Service Entry:** `ai-models/behavioral-threat-detection/scripts/run_api.py` (FastAPI + Uvicorn, default `127.0.0.1:8002`).
- **Endpoints:** `GET /health`, `POST /v1/predict`.
- **Contract Enforcement:** `stage` must be `"behavior"`; `input.features` requires the 4 non-negative integers only (`input.text` rejected with `400`). Findings never contain `start`/`end`.
- **Privacy & Error Safety:** Does not log raw activity payloads; returns generic `400 INVALID_REQUEST`, `503 MODEL_UNAVAILABLE`, `500 INTERNAL_ERROR`.
