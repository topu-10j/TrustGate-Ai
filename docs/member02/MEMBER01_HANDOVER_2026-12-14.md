> **SUPERSEDED:** This earlier handover refers to `feat/custom-injection-jailbreak-model`. Use Member 01's newer `feat/final-integration` branch and `MEMBER02_FINAL_INTEGRATION_REPORT_2026-12-14.md` for current API paths, pagination, MFA status/recovery, workspace, Combined Risk and release dependencies.

# Member 01 Backend & API Handover — Member 02 Integration Reference

**Handover date:** 2026-12-14  
**Owner:** Member 01 — Backend, Database & AI Architecture  
**Consumer:** Member 02 — Frontend & AI Model Development  
**Repository:** `topu-10j/TrustGate-Ai`  
**Reference branch:** `feat/custom-injection-jailbreak-model`  
**Read-only branch head observed during this continuation:** `131bb8bd35b2f4f758ae0e55a6548230284824f9`

## Coordination boundary

- Use the reference branch for API behavior and current backend source inspection; do not merge the entire branch into a frontend branch without coordination.
- Do not edit Member 01 backend modules, shared API contracts, model schemas, or database migrations without the owning member's approval.
- No GitHub commit, push, PR, merge, release, or upload is authorized by this handover.
- No passwords, API keys, access tokens, or database credentials are to be exchanged in chat.
- Backend authorization is authoritative. Frontend route visibility is only a UX control.

## Authentication and chat

- Cookie authentication uses an HttpOnly session cookie, `SameSite=Strict`, and `Secure` in network deployment. Frontend requests must use credentials (`withCredentials: true` or `credentials: "include"`). Never store session tokens in browser storage.
- Session lifetime is 30 minutes.
- `POST /api/chat` accepts `{ message, mode }`; mode is `general` or `enterprise`, and omitted mode defaults to `enterprise`. Input limit is 500 characters. General mode must never access company documents. Enterprise search is currently English-only.
- Chat must display scanner warnings and handle `INVALID_MESSAGE`, `INVALID_CHAT_MODE`, `LANGUAGE_NOT_SUPPORTED`, `SESSION_REQUIRED`, `ACCESS_DENIED`, `PROMPT_BLOCKED`, `RATE_LIMITED`, `CHAT_COOLDOWN`, `CHAT_BUSY`, `ANSWER_UNAVAILABLE`, `ANSWER_BLOCKED`, `SCANNER_UNAVAILABLE`, and `GENERAL_CHAT_UNAVAILABLE`.
- Honor the actual `Retry-After` response header when supplied.
- Gemini live verification was previously reported as passed by Member 01. OpenAI live verification remains pending.

## Persistent chat history

- `GET /api/chat/history?mode=general|enterprise`
- `DELETE /api/chat/history/:id`
- `POST /api/chat/reset`
- History is PostgreSQL-backed, owner-only, mode-scoped, and source permissions are rechecked. GET returns up to 100 newest entries; cursor pagination is not implemented. DELETE/reset return 204. A null `historyId` means the turn was not persisted. Retention enforcement remains unverified.

## Admin user and role management

- `GET/POST /api/admin/users`
- `PATCH /api/admin/users/:email`
- `POST /api/admin/users/:email/password-reset`
- `GET/POST /api/admin/roles`
- `PATCH /api/admin/roles/:name`
- `GET/POST /api/admin/account-scopes`
- `GET /api/audit`
- User listing uses `after` pagination, maximum 100 per page; no server-side search/filter exists. Always URL-encode email path segments and send the current `version` on updates. Refresh records after mutations. Handle `409 STALE_VERSION` and `428 VERSION_REQUIRED` by reloading.
- New/reset passwords require at least 16 characters. Built-in roles cannot be edited. The last active administrator is protected. Relevant changes revoke sessions and are audited. Assignable permissions must be read from `GET /api/admin/roles`; do not hardcode the permission catalog.

## Tenant/workspace and MFA

- Login supports `POST /api/auth/login?organization=<slug>`; organization switch uses `POST /api/auth/organization` with `{ organization, password, otp? | recoveryCode? }`. `GET /api/auth/me` reports the current organization. No public workspace create/list/update or membership-invitation API is available. Use only known slugs supplied by the team; do not invent listing endpoints.
- MFA endpoints: `POST /api/auth/mfa/start`, `/confirm`, `/disable`. Login accepts either `otp` or `recoveryCode`, never both. OTP is a six-character string. Confirmation and disable invalidate sessions; recovery codes are single-use. There is no standalone MFA status or recovery-code regeneration endpoint.
- Enrollment secrets and recovery codes must remain transient in component memory, never be logged or persisted.

## Five-model orchestration

Canonical model IDs: `injection_jailbreak`, `phishing`, `behavioral`, `dlp`, `document_rag`.

- Member 01 V4 Prompt Injection & Jailbreak model benchmark: accuracy 91.67%, binary threat recall 95.83%, false-positive rate 8.33%, test set 36; supplemental signal only, not a standalone blocking authority.
- Shared model request/response schemas are approved, but a final authenticated browser-facing Combined Risk endpoint and response contract are not published. Do not invent orchestration URLs or display fixture scores as real results. Fixtures must be clearly labeled.
- Model services remain internal; never expose model API keys in frontend code.

## Source and startup notes

The reference branch contains the backend modules listed in the handover, including `postgres-chat-history.js`, `postgres-access-admin.js`, `postgres-organizations.js`, `organization-backend.js`, and `postgres-mfa.js`. The Member 02 progress ZIP used as the starting frontend workspace predates this handover and does not contain all of those newer backend modules. Keep that archive's backend read-only and do not treat it as the current Member 01 backend.

Member 01's branch `TrustGate-backend/package.json` includes `postgres:migrate` and integrated startup scripts. Use the branch's README and designated migration/runtime database roles. Never run migrations against shared or production databases without coordination. No production staging URL has been verified.

## Verification boundary

The branch head and selected backend source files were inspected read-only. This does not verify a live PostgreSQL deployment, session persistence across restart, tenant isolation, MFA authenticator flow, production deployment, or a browser-based five-model orchestration. Member 01's reported backend tests (135 passed) and V4 inference tests (9 passed) are handover-reported results, not reruns from this Member 02 workspace.
