# Member 02 — Information and Data Required from Other Members

Use this as a handoff request. Share secrets only through the approved secret manager or private deployment channel; never put secret values in chat, source code, ZIP files, screenshots, or reports.

## Member 01 — Backend/API and contract owner

### A. Approved contract and branch
- Latest approved shared API contract version and file.
- Owning branch name and exact commit SHA.
- Confirmation which feature branches are approved to merge/deploy, especially General Chat (`mode=general|enterprise`).
- OpenAPI specification or equivalent request/response examples and error catalog.
- Confirmation that the contract is approved for Member 02 frontend integration.

### B. General / Enterprise Chat
- Approved `POST /api/chat` request/response contract including optional `mode`.
- Exact behavior when `mode` is omitted (legacy Enterprise compatibility).
- Scanner/masking rules, audit requirements, citation/source rules, cooldown/rate limits.
- Exact error semantics for `GENERAL_CHAT_UNAVAILABLE`, `INVALID_CHAT_MODE`, `ANSWER_UNAVAILABLE`, and `ANSWER_BLOCKED`.
- Approved deployed backend base URL and test-environment availability.

### C. Persistent Chat History / conversation lifecycle
- Confirm whether the local `GET /api/chat/history?mode=...` and `DELETE /api/chat/history/:id` implementation is approved, or provide the official conversation API contract.
- Supported create/list/read/update/archive/delete operations.
- Conversation/message ID formats, pagination, ordering, timestamps, retention, and maximum history size.
- Account ownership and tenant/workspace scoping rules.
- Session-expiry, revoked-access, concurrency, idempotency, and error behavior.
- PostgreSQL schema/migration owner, migration command, and test database instructions.

### D. Admin user and role management
- User list/detail/create/update/deactivate endpoints.
- Role enum and allowed role transitions.
- Admin-only authorization rules and audit event requirements.
- Pagination, validation, duplicate/conflict, deletion/deactivation semantics.

### E. Tenant / workspace
- Tenant and workspace identifiers and membership schema.
- Active workspace selection and session binding behavior.
- Invite/join/leave/remove operations and membership roles.
- Isolation rules for chat, documents, vault, audit, incidents, and model requests.
- Cross-tenant denial behavior and audit evidence.

### F. MFA
- Enrollment, challenge, verify, TOTP/OTP, recovery-code, rotation and revoke endpoints.
- Rate limits, expiry, resend, lockout, and error responses.
- Session state before and after MFA completion.
- Approved frontend flow and security requirements.

### G. Five-model orchestration / combined risk
- Authenticated backend proxy/orchestrator endpoint; browser must never call internal model services directly.
- Health aggregation for all five models.
- Per-model routing, request/response schemas, validation, model IDs and versions.
- Partial outage/timeout behavior and availability statuses.
- Result fields: risk score, severity/band, findings, latency, request/correlation ID, and error details.
- Combined-risk calculation and tie/missing-score policy; confirm the shared contract's max-score rule and risk bands.
- Audit, authorization, tenant isolation, rate limiting, and fail-closed requirements.
- Backend automated tests for authorization, invalid input, missing model, timeout, partial outage, and cross-tenant access.

### H. Test access and release evidence
- Staging/test base URL (not a production secret).
- Safe test-account creation instructions and roles; do not send passwords in this document.
- Backend test command and expected test results.
- PostgreSQL test instance/migration procedure or approved isolated test database.

## Member 03 — Security Engine / DLP / model owner

- Latest approved Security Engine/DLP contract version, branch, and commit SHA.
- Model/service inventory: exact model ID, owner, version, purpose, and which of the five model slots it occupies.
- Private internal base URL and health endpoint for each service.
- Exact request and response JSON schemas, including required/optional fields, score ranges, categories, spans, labels, and request-ID behavior.
- Authentication method (if any), header name, secret environment-variable name, and rotation procedure. Send secret values only through the approved secret manager.
- Timeout, retry, rate-limit, concurrency, maximum payload, and partial-failure behavior.
- Model health/readiness semantics and sample sanitized request/response fixtures.
- Evaluation/model card, dataset provenance, limitations, known false-positive/false-negative behavior, and risk-score calibration/bands.
- Backend integration tests proving schema validation, auth, fail-closed behavior, and no direct public/browser access.
- Confirm the development fallback for `MODEL_API_KEY` is removed or disabled in production; rotate any key previously disclosed in chat. Never reuse an exposed key.
- Confirm how DLP scanning/masking is applied to prompts, user data, model output, logs, and audit events.

## Member 04 — DevOps / deployment owner

- Latest `docker-compose.staging.yml`, Dockerfiles, `.dockerignore`, and exact branch/commit SHA.
- Confirmation that the Member 02 overlay `docker-compose.member02.override.yml` is compatible with the current base Compose file.
- Service names, Docker networks, internal DNS names, ports, health checks, dependencies, and startup order.
- Approved environment-variable names for backend, PostgreSQL, Gemini/OpenAI provider, Security Engine, and all model services. Provide names/placeholders only in docs; secret values go into secret manager.
- Secret manager location/access process, rotation schedule, and confirmation that no secret is baked into images or committed files.
- Staging backend/frontend URLs, TLS details, allowed origins, cookie domain/SameSite/Secure settings, reverse-proxy routes, and SSE proxy buffering/timeouts.
- PostgreSQL version, connection injection method, persistent volume/backup policy, migration execution and rollback procedure.
- CI/CD workflow, build/test/security-scan commands, artifact publishing process, deployment approval and rollback steps.
- Container registry/image names, tags, health/monitoring/logging endpoints, resource limits, and expected readiness criteria.
- Confirmation that the existing `MODEL_API_KEY` fallback is not silently used; rotate the previously exposed credential and inject the new value securely.
- Docker Compose validation output and staging smoke-test evidence for backend, frontend, database, Security Engine, Phishing, and Behavioral services.

## Project owner / user — items not owned solely by Members 01/03/04

- Authoritative Git clone with `.git` metadata, correct remote, and approved Member 02 branch; or confirm the exact baseline commit and provide a fresh archive.
- `TrustGate_AI_Final_Work_Distribution.md` or the authoritative 33-task assignment document.
- Approved staging test account provisioning (do not share passwords in chat).
- 3–5 consenting real testers and permission to record feedback; do not fabricate this evidence.
- Review/approval of the demo script and actual demo recording.
- Final acceptance of any remaining out-of-scope tasks or external dependency blockers.

## Acceptance rule

Member 02 should not invent endpoints, auth rules, schemas, environment-variable names, model results, or credentials. Until the relevant owner supplies an approved contract and test evidence, mark the dependent feature `BLOCKED` or `PENDING CONTRACT`; continue independent frontend, accessibility, security, and test work meanwhile.
