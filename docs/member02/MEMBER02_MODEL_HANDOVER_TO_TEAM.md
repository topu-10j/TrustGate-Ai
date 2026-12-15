# Member 02 Model Handover to Team (Members 01, 03, and 04)

**Owner:** Member 02 (Tasks 10–17)  
**Branch:** `feat/member02-final-integration` (local branch prepared from `origin/feat/final-integration`)  
**Contract Compliance:** Shared Model Contract `1.0` (`contracts/model-request.schema.json`, `contracts/model-response.schema.json`, `contracts/check_contracts.py` **14/14 PASS**)

---

## 1. Phishing Detection Model (`phishing`)

- **Status:** Complete locally (FastAPI service + Contract 1.0 validation + SHA-256 verification + optional `X-API-Key` enforcement); awaiting integrated container/runtime connection in Member 01/04 staging.
- **Model ID:** `phishing`
- **Model Version:** `phishing-mlp-1.0.0`
- **Artifact Path:** `ai-models/phishing-detection/artifacts/phishing_model.npz`
- **Artifact SHA-256:** `746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea`
- **Supported Stages:** `input`, `retrieval`, `output`, `document`
- **Threat Category:** `PHISHING`
- **Endpoints:**
  - `GET /health` and `GET /health/ready` (`200` when ready, `503` if artifact missing or checksum mismatch)
  - `POST /v1/predict` (requires `X-API-Key` when `MODEL_API_KEY` or `MODEL_API_KEY_FILE` is set)
- **Synthetic Benchmark (`ai-models/phishing-detection/reports/evaluation_metrics.json`):**
  - *Disclosure: Trained and evaluated on synthetic data only (`360` test samples); not a claim of production threat recall on real-world phishing traffic.*
  - Accuracy: `1.0` | Precision: `1.0` | Recall: `1.0` | F1: `1.0` | ROC-AUC: `1.0` | ECE: `0.0003`
  - Latency: mean `0.7004 ms`, p50 `0.6671 ms`, p95 `1.1763 ms`
- **Startup Instructions:**
  - Local: `cd ai-models/phishing-detection && PHISHING_MODEL_SHA256=746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea python scripts/run_api.py` (default `127.0.0.1:8001`)
  - Docker Compose overlay: `docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml up -d phishing-model`
  - Backend env example: `TRUSTGATE_MODEL_PHISHING_URL=http://127.0.0.1:8001/v1/predict` (or TLS reverse-proxied URL in `model_net`), `TRUSTGATE_MODEL_PHISHING_VERSION=phishing-mlp-1.0.0`

---

## 2. Behavioral Threat Detection Model (`behavioral`)

- **Status:** Complete locally (FastAPI service + Contract 1.0 validation + SHA-256 verification + optional `X-API-Key` enforcement); awaiting integrated container/runtime connection in Member 01/04 staging.
- **Model ID:** `behavioral`
- **Model Version:** `behavioral-resmlp-1.0.0`
- **Artifact Path:** `ai-models/behavioral-threat-detection/artifacts/behavioral_model.npz`
- **Artifact SHA-256:** `7b486d444124676d0d78a6e48c5f78122e6a94fb0f36a5af2d226d671c9c145a`
- **Supported Stages:** `behavior` (server-generated feature vector `{requests_5m, failed_logins_5m, denied_requests_5m, documents_accessed_5m}`; rejects text inputs and never emits text spans)
- **Threat Category:** `BEHAVIORAL_ANOMALY`
- **Endpoints:**
  - `GET /health` and `GET /health/ready` (`200` when ready, `503` if artifact missing or checksum mismatch)
  - `POST /v1/predict` (requires `X-API-Key` when `MODEL_API_KEY` or `MODEL_API_KEY_FILE` is set)
- **Synthetic Benchmark (`ai-models/behavioral-threat-detection/reports/evaluation_metrics.json`):**
  - *Disclosure: Trained and evaluated on synthetic session-grouped activity data (`425` test samples).*
  - Accuracy: `0.9976` | Precision: `0.9912` | Recall: `1.0` | F1: `0.9956` | FPR: `0.0032` | ROC-AUC: `1.0`
  - Latency: mean `0.0809 ms`, p50 `0.0747 ms`, p95 `0.1253 ms`
- **Startup Instructions:**
  - Local: `cd ai-models/behavioral-threat-detection && BEHAVIORAL_MODEL_SHA256=7b486d444124676d0d78a6e48c5f78122e6a94fb0f36a5af2d226d671c9c145a python scripts/run_api.py` (default `127.0.0.1:8002`)
  - Docker Compose overlay: `docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml up -d behavioral-model`
  - Backend env example: `TRUSTGATE_MODEL_BEHAVIORAL_URL=http://127.0.0.1:8002/v1/predict`, `TRUSTGATE_MODEL_BEHAVIORAL_VERSION=behavioral-resmlp-1.0.0`

---

## 3. Fail-Closed Guarantees

- Missing or SHA-256-mismatched artifacts cause `/health` & `/health/ready` to return `503` and `/v1/predict` to return `503 MODEL_UNAVAILABLE`.
- When `MODEL_API_KEY` or `MODEL_API_KEY_FILE` is set, missing or invalid `X-API-Key` returns `401 UNAUTHORIZED` via constant-time comparison.
- Neither service is called directly by the browser; only the authenticated `TrustGate-backend` orchestrator invokes them over loopback/private network.
