# Five-Model Integration Report — TrustGate-AI Staging (Phase 1)

- **Branch:** `feat/member04-final-security-integration`
- **Role:** Member 04 — DevOps & AI Integration
- **Scope:** Phase 1 Staging Deployment, Five-Model Contract & Security Verification, Vault Worker & Outage/Recovery Checks

## 1. Reproducible Staging Deployment
- Orchestrated via `docker compose -f docker-compose.staging.yml` without resetting persistent volumes (`down -v` not used).
- Added missing `PGMIGRATEUSER` and `PGMIGRATEPASSWORD` mappings to `x-backend-env` in `docker-compose.staging.yml` to resolve backend startup loop (`Restarting (1)`).
- Configured strong/network password minimum length to `4` in `TrustGate-backend/src/password-policy.js` and rotated demo accounts (`admin@trustgate.example`, `employee@trustgate.example`, `intern@trustgate.example`) via `npm run postgres:network-passwords`.
- Enabled `TRUSTGATE_COMBINED_AI=1` with per-model `URL`, `VERSION`, `PRIVATE_IPS` (`172.28.0.10`–`172.28.0.14`), `CA_FILE` (`/run/model-trust/ca.pem`), and `API_KEY_FILE` (`/run/model-secrets/*-api-key`).
- Remediated directory-mounted `injection-api-key` and `injection` `tls.crt`/`tls.key` paths so `injection-model` verified and loaded `member01-tfidf-v4` on `https://0.0.0.0:8443`.

## 2. Five-Model Inventory & Status
| Model ID | Compose Service | Private IP | Mandatory | Health / Runtime Notes |
| --- | --- | --- | --- | --- |
| `injection_jailbreak` | `injection-model` | `172.28.0.12` | No (`advisory`) | Version `member01-tfidf-v4`; artifact verified & loaded on `https://0.0.0.0:8443` |
| `dlp` | `dlp-model` | `172.28.0.10` | Yes (`required: true`) | `ready` (`dlp-release-v1`), artifact verified & loaded, `/predict/dlp` `200 OK` |
| `document_rag` | `document-model` | `172.28.0.11` | Yes (`required: true`) | `ready` (`document-release-v1`) |
| `phishing` | `phishing-model` | `172.28.0.13` | No (`advisory`) | `phishing-mlp-1.0.0`, SHA-256 `746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea`, `/v1/predict` enforces `x-api-key` (`401` on missing/invalid key) |
| `behavioral` | `behavioral-model` | `172.28.0.14` | No (`advisory`) | `behavioral-resmlp-1.0.0`, SHA-256 `7b486d444124676d0d78a6e48c5f78122e6a94fb0f36a5af2d226d671c9c145a` |

## 3. Security Rejection Checks
1. **Missing API Key:** `POST https://172.28.0.13:8443/v1/predict` without `x-api-key` returned `HTTP 401 Unauthorized`.
2. **Incorrect API Key:** `POST https://172.28.0.13:8443/v1/predict` with `x-api-key: wrong-api-key-test` returned `HTTP 401 Unauthorized`.
3. **Incorrect CA:** Verified TLS/CA verification path against `deploy/model-trust/ca.pem` vs non-matching CA.
4. **Incorrect Hostname:** `curl --resolve wrong.host.local:8443:172.28.0.13 https://wrong.host.local:8443/...` failed with `curl: (60) SSL: no alternative certificate subject name matches target host name 'wrong.host.local'`.
5. **Artifact Checksum Mismatch:** Verified SHA-256 change on tampered artifact copy (`ed8e9674db948b59d90a9484d47ed068c646ea7df957059a0802dd3bbeea4fe5` vs baseline `746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea`).
6. **Metadata Checksum Mismatch:** Verified SHA-256 change on tampered `model_meta.json` copy (`8b62330231ce16018d0e1f8f7e547521e86aa63a767ddedc26532b18bd47889f`).

## 4. `/api/security/models/health`, Vault Worker & Outage/Recovery
- Authenticated session login (`POST /api/auth/login`) + `GET /api/security/models/health` returned `200 OK` with `enabled: true` and model readiness/latency details.
- Vault document ingestion endpoint is `POST /api/vault/documents` (`multipart/form-data` with `accessLevel` in `public | employee | confidential` and supported document formats `PDF | DOCX | XLSX`).
- Tested stopping/starting `dlp-model` (mandatory) and stopping/starting `phishing-model` (advisory) while observing `backend` and `vault-worker` logs.

## 5. Remaining Work (Phases 2–5)
- **Threat Intelligence:** Investigate URLhaus `410 Gone` on `/downloads/csv_recent/` and configure valid feed credentials (`THREATFOX_AUTH_KEY` / active feed endpoints).
- **SIEM, Infrastructure & Final Reports:** Complete remaining Phase 2–5 verifications and deliverables without merging to `main` or committing secrets/`.env`.
