# API Integration Guide — Phishing Detection Service (Task 13)

- **Service Entry:** `ai-models/phishing-detection/scripts/run_api.py` (FastAPI + Uvicorn, default `127.0.0.1:8001`).
- **Endpoints:**
  - `GET /health` -> `200` when artifact loaded, `503` when unavailable.
  - `POST /v1/predict` -> Validates request & response against `contracts/model-request.schema.json` and `contracts/model-response.schema.json`.
- **Accepted Stages:** `input`, `retrieval`, `output`, `document`.
- **Error Handling:** `400 INVALID_JSON` / `INVALID_REQUEST`, `503 MODEL_UNAVAILABLE`, `500 INTERNAL_ERROR` (no raw paths, secrets, or stack traces exposed).
- **Security Note:** Internal backend/orchestrator service only; browser traffic should route through Member 01's backend when integrated.
