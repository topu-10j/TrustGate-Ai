# TrustGate AI — Member 02 Frontend Integration

This React 18 + Vite frontend integrates with Member 01's approved backend API reference on `feat/final-integration`. The OpenAPI 3.1 file is the machine-readable source of truth: `docs/openapi.json`. The shared behavior and model policy are described in `docs/shared-api-contract.md`.

## Local development

1. Use Node.js 22 or later and PostgreSQL configured according to `TrustGate-backend/README.md` on the approved backend branch.
2. In `TrustGate-backend`, install dependencies with `npm ci`, apply migrations using the designated migration account (`npm run postgres:migrate`), then start the integrated local backend with `npm run start:integrated-local` for synthetic/local acceptance. A configured approved provider is required for live General Chat.
3. In `frontend`, copy `.env.example` to `.env.local` and run `npm ci`, `npm test`, then `npm run dev`.
4. Open `http://127.0.0.1:5173`. The API defaults to `http://127.0.0.1:3000`. Keep the hostname consistent (`127.0.0.1`, not a mixture of `localhost` and `127.0.0.1`) so credentialed cookie requests satisfy the backend CORS policy.

The Member 02 archive currently contains an older backend snapshot. Do not use that snapshot as proof that the latest Member 01 routes are running. Integrate the current backend source only in a coordinated local workspace; do not overwrite Member 01-owned backend modules, shared contracts, or migrations.

## Staging and production

- Build the frontend with `.env.staging.example` for Member 04's Nginx origin `https://localhost:8443` (or set the actual approved frontend origin at build time).
- Browser requests must target the same HTTPS origin. Nginx forwards `/api` to the backend service.
- The browser must never call internal model services directly and must never receive `MODEL_API_KEY`, Gemini/OpenAI credentials, PostgreSQL credentials, MFA keys, or session tokens.
- Keep session authentication in HttpOnly cookies with `withCredentials: true`; do not persist bearer/session tokens in localStorage or sessionStorage.
- No public staging URL has been verified in this handover. A local self-signed staging origin is not a production certificate or deployment acceptance.

## Implemented frontend contract flows

- Cookie login, `/api/auth/me` session restoration, logout, organization-aware login and MFA challenge.
- General/Enterprise Secure Chat, mode-specific cursor-paginated history, delete/reset, backend citations, warning/error handling, and `Retry-After` preservation.
- MFA status, enrollment, confirmation, disable and recovery-code regeneration; recovery codes remain transient and require re-login after rotation.
- Current-workspace listing/rename and known-slug organization switching. Workspace creation, invitations and global tenant discovery are intentionally absent.
- Admin workspace members/roles, server-supplied permissions, search/status/role filters, pagination, versioned mutations and password reset. Permanent account deletion is not implemented.
- Account/document scopes with server versions; Vault upload, metadata update, archive and separately confirmed permanent deletion of archived documents only.
- Security incidents, credentialed alert EventSource, model configuration/health probes, and backend-supplied Combined Risk stage/model rendering.
- Prompt/URL text inspection through the authenticated backend scanner. Phishing and Behavioral worker APIs are not called directly from the browser; Behavioral features are server-derived.

## Security and fail-closed behavior

- `409 MODEL_REVIEW_REQUIRED` and `503 MODEL_INSPECTION_UNAVAILABLE` are presented as review/unavailable states; no answer is composed or displayed locally.
- A mandatory model outage is never shown as SAFE/ALLOW in the Combined Risk component.
- An unavailable advisory model may be shown as unavailable, preserving the backend aggregate decision.
- `GET /api/security/models/health` performs synthetic contract probes. Readiness is not a model-quality or production-deployment certification.
- Use actual `Retry-After` values. Treat `409 STALE_VERSION` and `428 VERSION_REQUIRED` as reload/reconcile flows.

## Test status of this archive

The local frontend unit suite and JS/JSX syntax checks are rerun in the accompanying Member 02 report. A clean dependency installation and Vite production build could not be completed in this environment because the npm registry request timed out and the offline cache lacked a locked package. Browser E2E, live PostgreSQL migration/tenant acceptance, Docker staging, and real five-model service connectivity remain release gates.

See `docs/member02/MEMBER02_FINAL_INTEGRATION_REPORT_2026-12-14.md` for the task-by-task status and external dependencies.
