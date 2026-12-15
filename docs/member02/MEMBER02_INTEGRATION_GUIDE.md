> **HISTORICAL GUIDE:** This guide predates Member 01's `feat/final-integration` branch. The current endpoint, security and deployment instructions are in `frontend/README.md` and `MEMBER02_FINAL_INTEGRATION_REPORT_2026-12-14.md`.

# Member 02 Integration Guide

## Scope and ownership

Member 02 owns `frontend/`, `ai-models/phishing-detection/`, `ai-models/behavioral-threat-detection/`, `docs/member02/`, and `scripts/member02/`.

The current archive also contains `TrustGate-backend/` and `security-engine/`. They were inspected read-only to identify integration boundaries. Do not modify those areas or the shared `contracts/` and `docs/shared-api-contract.md` without the owning member's approval.

## Frontend connection

- Frontend: React 18 + Vite 6, default local origin `http://127.0.0.1:5173`.
- Backend: current frontend API client defaults to `http://127.0.0.1:3000`.
- Authentication: HttpOnly session cookie; Axios requests use `withCredentials: true`.
- Do not store session cookies, passwords, access tokens, or session identifiers in browser storage.
- Configure only approved values in `.env.example` / `.env.production.example`; never commit `.env*` local secrets.

## Contract-backed endpoints

Use only the endpoints and request/response fields in `docs/shared-api-contract.md` v1.0 until Member 01 approves a newer revision. The current frontend uses:

| Feature | Contract endpoint | Current frontend integration |
|---|---|---|
| Login/session | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` | Cookie session flow |
| Chat | `POST /api/chat`, `POST /api/chat/reset` | Enterprise-compatible baseline; mode upgrade is not server-confirmed by v1.0 |
| Prompt scan | `POST /api/security/scan` | Existing Prompt Scanner only; not phishing detection |
| Documents/vault | `/api/documents`, `/api/vault/documents` | Existing document list and Admin Vault workflows |
| Account scopes | `GET/POST /api/admin/account-scopes` | Existing scope management; not user/role CRUD |
| Audit/incidents | `GET /api/audit`, `GET/PATCH /api/security/incidents` | Audit analytics/export and incident actions |
| Alerts | `GET /api/security/alerts` | Credentialed EventSource status and alert updates |

## General Chat feature flag

The local `.env.example` sets `VITE_ENABLE_GENERAL_CHAT_MODE=true` for this WIP, which includes the reviewed `feat/general-chat` backend implementation. `.env.production.example` remains `false` until that backend is deployed and a Gemini or OpenAI provider is configured. General mode is stateless, receives no workspace documents or citations, and applies input/output scanning; the UI warns users not to submit confidential content.

## Internal model services

The Phishing and Behavioral services expose internal `GET /health` and `POST /v1/predict` APIs. These are private model-service interfaces, not browser-facing endpoints. The frontend must not call them directly in production. Member 01 must provide an approved authenticated backend proxy/orchestrator contract before live browser integration.

The current UI can show local test/fixture results only when clearly labeled. A missing model status or missing orchestrator response must remain unavailable; never fabricate a successful model response or combined risk score.

## Dependencies not present in the current shared contract

The following features require a newly approved backend contract before production completion:

- Conversation history CRUD and retrieval (Task 05).
- User and role CRUD beyond account scopes (Task 07).
- Tenant/workspace identity and membership (Task 08).
- MFA challenge, verification, and recovery (Task 09).
- Browser-safe phishing/model proxy, five-model status aggregation, per-model orchestrator output, and combined-risk response (Tasks 18–21 and 29).
- General Chat support was integrated locally from `feat/general-chat` commit `e95eb46`; it is still not merged into observed `main`. The Member 01-owned shared contract v1.0 remains unchanged. Keep the production feature flag false until the mode-aware backend is deployed and a provider is configured.

Do not create frontend calls to guessed endpoints. Once Member 01 publishes an approved contract, update `FRONTEND_API_MAPPING.md`, add contract fixtures/tests, then implement and verify one integration at a time.

## Local verification commands (Windows PowerShell)

From the repository root:

```powershell
.\scripts\member02\run_frontend_checks.ps1
.\scripts\member02\verify_member02_delivery.ps1
```

`run_frontend_checks.ps1` performs `npm ci`, `npm test`, and `npm run build`. `verify_member02_delivery.ps1` first checks required project-structure paths, then runs the shared contract validator and the two model test suites. If `uv` is installed, the script uses an isolated `uv run --no-project --with ...` environment for model tests; otherwise it uses the available Python 3 interpreter. A full clean package must be created with `scripts/member02/package_member02.ps1`; it verifies the extracted archive again before reporting success.

If Windows Application Control blocks a model virtual environment, use the approved `uv run --no-project --with ...` workflow documented in the project handoff rather than bypassing endpoint protection.

## Model artifact handling

The trained `.npz` weights and model metadata are retained in the delivery archive because the model tasks require saved artifacts. The root `.gitignore` does not blanket-ignore `ai-models/**/artifacts/`. Before any authorized GitHub push, check repository size limits and the team's artifact policy; use Git LFS or approved artifact storage if required. Raw/interim dataset paths remain ignored by Git, while the packaged synthetic data and split manifests are documented in the model cards/reports.


## Current Member 01 handover — 2026-12-14

Use `MEMBER01_HANDOVER_2026-12-14.md` as the current route/behavior reference for `feat/custom-injection-jailbreak-model` (read-only head `131bb8bd35b2f4f758ae0e55a6548230284824f9`). The shared API contract v1.0 has not yet been revised and still contains stale planned-feature wording. Do not edit that Member 01-owned contract.

The current backend branch has PostgreSQL-backed chat history, admin user/role management, organization routing, and TOTP MFA modules. These are enabled through integrated PostgreSQL startup and are not proven by merely seeing source files. The extracted Member 02 ZIP contains an older backend snapshot; do not run it as if it contained the new modules. Keep it unchanged and coordinate a separate backend checkout with Member 01 for live testing.

Member 02's current local frontend WIP adds client methods/UI for these routes. It does not make workspace listing available, does not expose internal model services to the browser, and does not create the unpublished five-model orchestration/Combined Risk endpoint. Keep Combined Risk fixture data clearly labeled and never display it as a real security result.


### Session expiry and SSE reconnect

- Native `EventSource` retries interrupted alert streams automatically. The client performs a credentialed `/api/auth/me` probe on stream errors; HTTP 401 expires the frontend session, while network errors remain reconnectable.
- The top bar also probes the authenticated session periodically for every role, so an idle page does not silently retain a revoked 30-minute session.
- During the one-time MFA recovery-code display, session polling and the Admin alert stream are paused so the backend's intentional session invalidation does not remove the recovery codes before the user saves them. Leaving that page with unsaved recovery codes expires the local UI session.
