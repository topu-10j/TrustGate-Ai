# Frontend API Mapping — TrustGate AI

Contract Source: `docs/shared-api-contract.md` v1.0 (`5736ee7`) + separate, not-yet-merged `feat/general-chat` (`e95eb46`); see `../GITHUB_AUDIT.md`

## 1. Verified Existing Backend Endpoints

| Endpoint | Method | Access | Frontend Caller | Contract Notes |
|---|---|---|---|---|
| `/api/auth/login` | POST | Public | `api.js:login` | Body `{email, password}` -> `{user: {email, role}}` + HttpOnly cookie |
| `/api/auth/me` | GET | Auth | `api.js:getCurrentUser` | Returns `{user: {email, role}}` or `401` |
| `/api/auth/logout` | POST | Session | `api.js:logout` | Returns `204` |
| `/api/chat` | POST | Auth | `api.js:sendChat` | Baseline `{message}` (<=500 chars); `feat/general-chat` adds optional `mode: "general" \| "enterprise"`. Returns `{answer, source, sources, warnings?}` |
| `/api/chat/reset` | POST | Auth | `api.js:resetChatContext` | Returns `204`; clears `lastQuestion` context |
| `/api/security/scan` | POST | Auth | `api.js:scanPrompt` | Body `{prompt}` (<=1000 chars) -> `{risk_score, risk_level, decision, threats, masked_prompt}` |
| `/api/documents` | GET | Auth | `api.js:getReadableDocuments` | Role/scope-filtered `{documents}` |
| `/api/vault/documents` | GET | Admin | `api.js:getVaultDocuments` | `{documents}` with `scopes`, `scanStatus`, `archivedAt` |
| `/api/vault/documents` | POST | Admin | `api.js:uploadVaultDocument` | Multipart `title`, `accessLevel`, `file` (PDF/DOCX/XLSX <= 5 MiB) |
| `/api/vault/documents/:id` | PATCH | Admin | `api.js:updateVaultDocument` | `{title, accessLevel}` |
| `/api/vault/documents/:id/archive` | POST | Admin | `api.js:archiveVaultDocument` | Returns `{document}` |
| `/api/vault/documents/:id/scopes` | POST | Admin | `api.js:updateVaultScopes` | `{scopes: [{kind, value}]}` |
| `/api/admin/account-scopes` | GET | Admin | `api.js:getAccountScopes` | Query `?email=...` -> `{email, scopes}` |
| `/api/admin/account-scopes` | POST | Admin | `api.js:updateAccountScopes` | `{email, scopes}` -> `{scopes}` |
| `/api/audit` | GET | Admin | `api.js:getAuditEvents` | `{events: [{timestamp, role, decision, reasonCode}]}` |
| `/api/security/incidents` | GET | Admin | `api.js:getIncidents` | `{incidents}` |
| `/api/security/incidents/:id` | PATCH | Admin | `api.js:updateIncident` | `{status: "acknowledged" \| "resolved"}` |
| `/api/security/alerts` | GET | Admin | `api.js:openAlertsStream` | SSE stream, `incident` event, `withCredentials: true` |

## 2. Internal Model Contract (Not Public Browser APIs)

Defined in `contracts/model-request.schema.json` and `contracts/model-response.schema.json`:
- Internal model IDs: `injection_jailbreak`, `phishing`, `behavioral`, `dlp`, `document_rag`.
- `POST /v1/predict` and `GET /health` are internal services only (`docs/shared-api-contract.md` §12, §14).
- Frontend must **not** call internal model services directly; browser integration awaits Member 01 backend orchestrator/proxy routes.

## 3. Unmapped / Missing Contracts (Blocked Tasks)

- **Chat History (Task 05):** No `/api/conversations` or history search/archive endpoints.
- **Admin User/Role CRUD (Task 07):** Only `/api/admin/account-scopes` exists.
- **Multi-Tenant Workspace (Task 08):** No tenant ID or workspace membership APIs.
- **MFA (Task 09):** No OTP/recovery challenge endpoints.
- **Phishing / 5-Model / Orchestrator Browser APIs (Tasks 18–21):** Pending approved backend routes.

## Member 01 handover extension — 2026-12-14

Reference: `docs/member02/MEMBER01_HANDOVER_2026-12-14.md`, read-only backend branch `feat/custom-injection-jailbreak-model` at `131bb8bd35b2f4f758ae0e55a6548230284824f9`.

| Feature | Current endpoint | Frontend implementation | Limits / verification |
|---|---|---|---|
| Mode-aware chat | `POST /api/chat` `{message, mode?}` | Existing Secure Chat selector and service; missing mode remains Enterprise-compatible | Max 500 chars; Enterprise search English-only; live PostgreSQL/provider test pending |
| History | `GET /api/chat/history?mode=...`, `DELETE /api/chat/history/:id`, `POST /api/chat/reset` | API methods and Secure Chat history list/open/delete | Up to 100 newest; no cursor; live owner/source-permission test pending |
| Admin users | `GET/POST /api/admin/users`, `PATCH /api/admin/users/:email`, password reset route | Admin management panel, URL-encoded email, versioned mutations, 16+ char passwords | Up to 100/page; no search/filter; live DB verification pending |
| Roles | `GET/POST /api/admin/roles`, `PATCH /api/admin/roles/:name` | Dynamic role/permission UI reads assignable permissions from backend | Built-in roles read-only; stale version reload; live DB verification pending |
| Account scopes | `GET/POST /api/admin/account-scopes` | Existing scope UI now resolves account version and sends it with updates | No live DB test yet |
| Organization | `POST /api/auth/login?organization=slug`, `GET /api/auth/me`, `POST /api/auth/organization` | Login slug field and Settings switch form | No public workspace list/create/invite API; only team-known slugs |
| MFA | Login accepts `otp` or `recoveryCode`; `POST /api/auth/mfa/start|confirm|disable` | Login challenge, enrollment, confirmation, disable, transient recovery-code display | No status/regeneration API; live authenticator flow pending |
| Combined Risk | No final authenticated browser endpoint/response contract | Existing unavailable state; no browser-side score aggregation | Never display fixture scores as real results |

All administrative and security endpoints rely on server-side authentication and authorization. The UI is not an authorization boundary. Keep the Member 01 backend and shared contract files read-only unless coordinated.


### Alert stream session behavior

`GET /api/security/alerts` remains cookie-authenticated. The browser's native `EventSource` reconnect behavior is retained; on stream errors the client probes `/api/auth/me` and expires the app session only on HTTP 401. Network interruptions do not force logout. A periodic session probe covers non-Admin roles too.
