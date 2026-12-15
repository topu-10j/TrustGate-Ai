# Behavioral Threat Detection AI — Stage 1 Audit (Member 02)

**Date:** 2026-12-03  
**Scope:** Tasks 14–17 (`ai-models/behavioral-threat-detection/`)  
**Contract Baseline:** `docs/shared-api-contract.md` v1.0 (`5736ee7`), `contracts/model-request.schema.json`, `contracts/model-response.schema.json`

## 1. Repository & Schema Audit Findings
- **Existing Behavioral Code:** Searched `TrustGate-backend/` and `security-engine/` — **no behavioral ML detector exists**.
- **Real Backend Activity Tables Inspected:**
  - `TrustGate-backend/src/postgres-audit.js`: records `occurred_at`, `role`, `decision` (`allowed` | `denied`), `reason_code`.
  - `TrustGate-backend/src/postgres-knowledge.js`: records `trustgate_incidents` (`PROMPT_BLOCKED`, `FILE_REJECTED`, `CHAT_COOLDOWN`) and `trustgate_chat_limits` (strike counts in 5-minute window).
- **Important Schema Constraint:** The real backend tables do **not** contain login hour, geolocation, device fingerprint, or PII fields, and `contracts/model-request.schema.json` strictly forbids `additionalProperties` and `text` for `model_id: "behavioral"`.

## 2. Exact Contract Requirements (`behavioral`)
- **Internal Endpoints:** `POST /v1/predict`, `GET /health`
- **Request (`contracts/model-request.schema.json`):**
  - `schema_version`: `"1.0"`, `request_id`: string (1..128), `model_id`: `"behavioral"`, `stage`: `"behavior"`
  - `input`: `{ "features": { "requests_5m": int>=0, "failed_logins_5m": int>=0, "denied_requests_5m": int>=0, "documents_accessed_5m": int>=0 } }` (`text` forbidden; extra fields forbidden)
- **Response (`contracts/model-response.schema.json`):**
  - `model_id`: `"behavioral"`, `risk_score`: integer `0..100`, `latency_ms`: number `>= 0`
  - `findings`: array of `{ "threat_type": "BEHAVIORAL_ANOMALY", "confidence": number 0..1 }` (**MUST NOT contain `start` or `end` spans**).
