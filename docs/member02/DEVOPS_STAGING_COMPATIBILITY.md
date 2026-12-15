# Member 02 ↔ Member 04 staging compatibility audit

Audit date: 2026-12-04  
Repository reviewed: `topu-10j/TrustGate-Ai`, default branch `main`  
Reviewed GitHub file revision prefix: `f8d5119`

## What was verified in the DevOps handover

The repository contains `docker-compose.staging.yml`, `TrustGate-backend/Dockerfile`,
`frontend/Dockerfile`, `security-engine/Dockerfile`, `TrustGate-backend/.env.example`,
`DEVOPS_README.md`, `INFRASTRUCTURE_REPORT.md`, `BASELINE.md`, and
`LOAD_TEST_REPORT.md`. The staging compose file defines PostgreSQL, backend,
vault worker, `model-api`, and frontend services. It attaches the Member 03/04
`security-engine` model API to `app_net` and maps port 8000 to the host.

The handover says Model API requests use `x-api-key`. The checked-in
`security-engine/inference_api.py` reads `MODEL_API_KEY`, but also contains a
development fallback when that variable is absent. The staging compose file
reviewed did not pass `MODEL_API_KEY` to `model-api`. The credential copied into
the handover was disclosed in chat and must be rotated; do not reuse it.

## Member 02 model services

Member 02's trained Phishing and Behavioral FastAPI services are separate from
`security-engine/inference_api.py`:

- Phishing: internal `GET /health`, `POST /v1/predict`, default port 8001.
- Behavioral: internal `GET /health`, `POST /v1/predict`, default port 8002.
- Both validate the shared request/response schemas in `contracts/`.
- Neither service defines `x-api-key` authentication in its current contract.

The checked-in staging `model-api` is not a substitute for these two models:
its Phishing and Behavioral handlers are simple keyword rules, not the trained
Member 02 model artifacts.

## Changes made in this Member 02 working copy

- Added one Dockerfile per Member 02 model service.
- Added `docker-compose.member02.override.yml` to start both services on the
  existing `app_net`, without publishing their ports on the host.
- Added a required `MODEL_API_KEY` environment override for the existing
  `model-api` service so Compose refuses to silently rely on its code fallback.
- Added startup and log commands to `PROVIDER_AND_MODEL_SERVICE_SETUP.md`.
- Did not edit Member 04's base Compose file, Member 03's engine, or Member 01's
  backend contract. Did not add undocumented backend environment variable names.

Start command after setting rotated local secrets:

```sh
docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml up -d --build
```

Internal Member 02 model URLs from another container on `app_net`:

- `http://phishing-model:8001`
- `http://behavioral-model:8002`

## Verification performed in this environment

- Phishing API live loopback health: PASS; `/v1/predict`: HTTP 200.
- Behavioral API live loopback health: PASS; `/v1/predict`: HTTP 200.
- Phishing pytest: 5/5 PASS.
- Behavioral pytest: 5/5 PASS.
- Shared contract checks: 14/14 PASS.
- Member 02 preflight tests: 4/4 PASS.
- Frontend tests: 44/44 PASS.
- Security Engine read-only tests: 87/87 PASS.
- Backend full suite: 70/73; `pg` is unavailable and two Vault upload tests return 500 because locked npm dependencies are not installed.
- Backend `npm ci --offline`: BLOCKED because `xtend@4.0.2` is not cached; outbound registry DNS is unavailable in this runtime.
- Docker build / Compose startup: NOT RUN; Docker Engine is not installed in this runtime.
- Frontend production build: NOT RUN; Vite is unavailable because dependencies could not be installed.

## Remaining integration blockers

1. Member 01 must publish an approved authenticated backend proxy/orchestrator
   contract for the two Member 02 model services and all five model statuses.
2. Member 01 must confirm internal service URL and environment variable names,
   request IDs, timeouts, error policy, response validation, and fail-closed rules.
3. Member 03/04 must rotate the exposed Model API key and remove the source-code
   fallback in the owned security-engine code; Member 02 did not modify it.
4. Docker build, PostgreSQL integration, frontend production build, and browser
   acceptance must be run on a machine with Docker and installable dependencies.

This audit does not claim 100% project completion or production readiness.
