# Member 02 — Dependency Matrix (Continuation Audit)

| Task | Required dependency | Owner | Current readiness | Frontend impact |
|---|---|---|---|---|
| 01 | Full Git clone, branches, history, work distribution, approved contract | Member 01 / 02 | Partial: GitHub API verified main `f8d51193...`, frontend branch `9ee73c26...`, contract branch `5736ee7...`, General Chat branch `e95eb46...`; no `.git` or work-distribution file | Remote refs known; local working tree and full work distribution remain unverified |
| 02 | Shared contract and model schemas | Member 01 | Ready in archive | Mock API and 4 related tests pass |
| 03 | Existing chat/reset APIs | Member 01 | Existing APIs present | UX integrated; build/browser regression pending |
| 04 | `POST /api/chat` accepts `mode` | Member 01 | `feat/general-chat` server accepts optional `mode`, but branch is diverged/not merged into observed `main`; v1.0 still calls mode planned | Local WIP includes the mode-aware selector and backend implementation; General Chat is enabled only in local `.env.example`, production remains off pending Member 01 merge/contract approval and provider setup |
| 05 | Conversation CRUD endpoints | Member 01 | Not ready; absent from contract and inspected `TrustGate-backend/src/server.js` route table | Blocked |
| 06 | Backend `sources` array with approved fields | Member 01 / 04 | `id` and `title` available in baseline response shape | UI integrated for only these fields; live regression pending |
| 07 | Existing account scopes plus user/role CRUD | Member 01 | Scope endpoints exist; inspected contract/backend routes contain no user/role CRUD | Keep scopes UI; user/role CRUD blocked |
| 08 | Backend tenant/workspace identity and membership | Member 01 | Not ready; contract/backend auth exposes no tenant/workspace membership | Blocked |
| 09 | MFA challenge, OTP, recovery endpoints | Member 01 | Not ready; login contract/backend expose no OTP/recovery route | Blocked |
| 18 | Approved browser proxy/orchestrator for private phishing service | Member 01 / 02 | Model API and UI exist; no approved browser proxy in contract or inspected backend route table | Fixture/local-only; live production integration blocked |
| 19 | Five-model status aggregation | Member 01 + model owners | Not ready; no browser status endpoint for all five | Explicit unavailable/fixture statuses shown |
| 20 | Orchestrator per-model response list | Member 01 | Not ready | Member 02 local model responses render; full five-model breakdown pending |
| 21 | Orchestrator combined result following §15 max rule | Member 01 | Not ready | No browser scoring; unavailable state shown until response supplied |
| 22 | Credentialed SSE `/api/security/alerts` | Member 01 | Existing endpoint and EventSource client present | Live/reconnecting indicator wired; browser test pending |
| 23 | Admin audit endpoint and aggregates | Member 01 | `GET /api/audit` available; model aggregates absent | Date-filtered audit analytics available; model analytics pending |
| 24 | Incident list and PATCH endpoint | Member 01 | Existing contract endpoints present | Confirmation modal wired; live mutation verification pending |
| 25 | Audit data | Member 01 | Existing `GET /api/audit` | Date filters and safe export retained; browser verification pending |
| 26 | Safe rendering utilities/test runner | Member 02 | Ready | New security tests pass |
| 27 | Existing UI components | Member 02 | Ready | Selected accessibility fixes applied; full audit pending |
| 28 | Vite 6 dependency install/build | Member 02 | Install timed out in current environment | Lazy routes/chunks configured; build not verified |
| 29 | Existing backend session APIs plus approved model proxy/orchestrator and model service network | Member 01 / 02 | Baseline cookie-auth/chat/vault/audit/incident/SSE endpoints are integrated; model proxy/orchestrator route absent in inspected backend snapshot | Baseline integration present; new model integration blocked |
| 30 | Built app, browser automation and running backend | Member 02 / 01 | Not ready in current environment | Browser tests not run |
| 31 | Real participant and feedback session | User / Member 02 | Not started | Protocol prepared; no feedback claimed |
| 32 | Architecture facts and validated demo environment | Member 02 | Partial | Demo flow written; slides/video pending |
| 33 | Clean install/build/browser checks and fresh ZIP rerun | Member 02 | Blocked by dependency install/build | Final acceptance pending |


## Evidence boundary

The current ZIP contains `TrustGate-backend/` and `security-engine/`; these were inspected read-only. The backend route table includes the existing auth, chat/reset, prompt scan, documents/vault, account scopes, audit, incidents, and alerts routes, but no conversation CRUD, user/role CRUD, tenant/workspace, MFA, or five-model browser orchestration routes. No backend or shared-contract files were changed. GitHub refs were verified through the connected repository API; local `.git`/working-tree state remains unverified. See `docs/member02/GITHUB_AUDIT.md`.


## Updated dependency snapshot — 2026-12-14 (Member 01 handover)

| Area | New reference/readiness | Member 02 action | Remaining proof/dependency |
|---|---|---|---|
| Chat mode + history | Member 01 says READY; branch source contains mode-aware chat and PostgreSQL history handlers | Secure Chat sends mode, reads/deletes mode-scoped history, handles warning/error codes and Retry-After | Live PostgreSQL history, owner/source-permission regression, browser E2E |
| Admin users/roles/scopes | Routes are implemented behind PostgreSQL `accessAdmin`/Vault services | User/role management and versioned scope UI/API methods added | Live DB migration, stale-version/session-revocation/audit tests |
| Workspace/tenant | Login query and organization switch exist; no public workspace listing/create/invite API | Organization slug login and switch UI added; no invented listing endpoint | Known slug/member test accounts, schema isolation and session routing verification |
| MFA | TOTP start/confirm/disable and OTP/recovery login are implemented; no status/regeneration API | OTP/recovery login and Settings enrollment/disable flows added | Live authenticator/replay/recovery/session invalidation/rate-limit tests |
| Five-model orchestration | Canonical IDs and schemas approved; Combined Risk browser contract not published | Keep fixtures visibly labeled; no browser call to internal model services | Member 01 Tasks 23–26: authenticated proxy, readiness, partial failure, timeout and response schema |
| Deployment | No production staging URL verified | Continue local integration only | Member 04 verified URLs, TLS/CORS/SSE config and deployment runbook |
| Build/browser/acceptance | Frontend tests pass, but dependencies are not installed in this runtime | Continue source QA and tests | Clean `npm ci`, Vite build, browser E2E, accessibility/mobile audit, real-user validation and fresh ZIP extraction |

**Important source boundary:** The handover branch is an API reference only. The extracted Member 02 ZIP contains an older backend snapshot and is not a replacement for Member 01's current backend. Do not run its backend expecting the new admin/MFA/organization routes. Do not modify backend source or shared contract files without the owning member's coordination.
