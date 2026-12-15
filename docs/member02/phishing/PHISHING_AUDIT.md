# Phishing Detection AI — Stage 1 Audit (Member 02)

**Date:** 2026-12-03  
**Scope:** Tasks 10–13 (`ai-models/phishing-detection/`)  
**Contract Baseline:** `docs/shared-api-contract.md` v1.0 (`5736ee7`), `contracts/model-request.schema.json`, `contracts/model-response.schema.json`

## 1. Repository & Contract Audit Findings
- **Existing Phishing Code:** Searched `TrustGate-backend/` and `security-engine/` — **none exists**. `POST /api/security/scan` is prompt injection/jailbreak/DLP only (`security-engine/security/security_engine.py`).
- **Contract Validator:** Executed `uv run --with jsonschema==4.23.0 python contracts/check_contracts.py` → **`SUCCESS: 14/14 contract checks passed`**.
- **Python Environment:** Python `3.14.7` managed via `uv` (`0.12.13`), supporting `numpy`, `fastapi`, `uvicorn`, `pydantic`, `jsonschema`, `pyyaml`, `httpx`, and `pytest`.

## 2. Exact Contract Requirements (`phishing`)
- **Internal Endpoints:** `POST /v1/predict`, `GET /health`
- **Request (`contracts/model-request.schema.json`):**
  - `schema_version`: `"1.0"`
  - `request_id`: string (1..128)
  - `model_id`: `"phishing"`
  - `stage`: `"input" | "retrieval" | "output" | "document"` (not `"behavior"`)
  - `input`: `{ "text": string (1..1000) }` (`features` forbidden; `additionalProperties: false`)
- **Response (`contracts/model-response.schema.json`):**
  - `schema_version`: `"1.0"`, `request_id` echoed, `model_id`: `"phishing"`, `model_version`: string, `risk_score`: integer `0..100`, `latency_ms`: number `>= 0`
  - `findings`: array of `{ "threat_type": "PHISHING", "confidence": number 0..1, optional "start"/"end" within 0 <= start < end <= len(text) }`
- **Error Policy:** HTTP `400` for invalid requests, `503` if model artifact unavailable, `504` on timeout; never leak filesystem paths, stack traces, or raw input text.
