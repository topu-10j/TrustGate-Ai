# TrustGate shared API contract

The browser API is described by [OpenAPI 3.1](openapi.json). Model
workers use a separate contract, version `1.0`, defined by
the [request schema](../contracts/model-request.schema.json) and
[response schema](../contracts/model-response.schema.json).
READY means implemented in the designated backend mode. It does not
assert staging deployment or dependency health.

## Authentication and tenancy

The local API defaults to `http://127.0.0.1:3000`. Use
`credentials: "include"` or Axios `withCredentials: true`.
Use the same hostname in both browser origins. Sign-in issues
`trustgate_session` with HttpOnly, SameSite=Strict, Path=/api,
and a 30-minute expiry. Secure is required in network mode. Production
requires HTTPS and exact frontend origin and host allowlists. State-changing
requests must use an allowed browser origin. Never put session cookies or MFA
secrets in browser storage or logs.

Call `GET /api/auth/me` on startup. On `MFA_REQUIRED` resubmit login
with the same password and either a six-digit `otp` string or
`recoveryCode`. No session cookie is issued until MFA succeeds. To start
sign-in for a different organization without a cookie, use
`POST /api/auth/login?organization=<slug>`. With a current session, use
`POST /api/auth/organization` with the destination slug, destination
password, and destination factor when enabled. The server validates an
active account for the same email in the destination and replaces the
source session. It derives all subsequent tenant scope from the session.
Tenant accounts can have different credentials and MFA enrollments.

Built-in Intern, Employee and Admin document tiers remain available.
Dynamic roles require explicit grants. Clean, unarchived documents also
require every assigned department and project scope. Tenant membership
and current role are revalidated server-side. The local demo uses a separate
Bearer token from `POST /api/demo/session`; never use it for real login.

## Endpoint inventory

| Method | Path | Permission / mode | Status |
| --- | --- | --- | --- |
| GET | `/health` | Public process health | READY |
| POST | `/api/demo/session` | Local demo only | READY |
| POST | `/api/auth/login` | Public sign-in | READY |
| GET | `/api/auth/me` | Session | READY |
| POST | `/api/auth/logout` | Revokes supplied session, 204 | READY |
| POST | `/api/auth/organization` | Active account in source and destination | READY |
| GET | `/api/auth/mfa/status` | Own MFA status and recovery count | READY |
| POST | `/api/auth/mfa/start` | Session and current password | READY |
| POST | `/api/auth/mfa/confirm` | Session, password, new TOTP | READY |
| POST | `/api/auth/mfa/disable` | Session, password, TOTP or recovery code | READY |
| POST | `/api/auth/mfa/recovery-codes` | Session, password, unused current TOTP | READY |
| GET | `/api/workspaces` | Current session organization only | READY |
| PATCH | `/api/workspaces/{slug}` | Current tenant Admin, versioned rename | READY |
| POST | `/api/workspaces` | Platform provisioning HTTP route absent | BLOCKED |
| GET, POST | `/api/workspaces/{slug}/members` | Current tenant Admin, list/create | READY |
| PATCH | `/api/workspaces/{slug}/members/{email}` | Current tenant Admin, role/status/scopes | READY |
| POST | `/api/workspaces/{slug}/members/{email}/password-reset` | Current tenant Admin | READY |
| GET, POST | `/api/admin/users` | Tenant Admin, list/create | READY |
| PATCH | `/api/admin/users/{email}` | Tenant Admin, role/status/scopes | READY |
| POST | `/api/admin/users/{email}/password-reset` | Tenant Admin | READY |
| GET, POST | `/api/admin/roles` | Tenant Admin, list/create | READY |
| PATCH | `/api/admin/roles/{name}` | Tenant Admin, custom roles only | READY |
| POST | `/api/chat` | Chat mode permission | READY |
| POST | `/api/chat/reset` | `chat.enterprise`, integrated, 204 | READY |
| GET | `/api/chat/history` | `history.read`, integrated | READY |
| DELETE | `/api/chat/history/{id}` | Own turn and `history.delete`, 204 | READY |
| POST | `/api/security/scan` | `scanner.use` | READY |
| GET | `/api/documents` | `vault.read`, clean and authorized | READY |
| GET, POST | `/api/vault/documents` | Admin + `vault.manage`, list/upload | READY |
| PATCH | `/api/vault/documents/{id}` | Admin + `vault.manage` | READY |
| POST | `/api/vault/documents/{id}/archive` | Admin + `vault.manage` | READY |
| DELETE | `/api/vault/documents/{id}` | Admin + `vault.manage`, archived only, 204 | READY |
| POST | `/api/vault/documents/{id}/scopes` | Admin + `vault.manage` | READY |
| GET, POST | `/api/admin/account-scopes` | Admin + `vault.manage` | READY |
| GET | `/api/audit` | `audit.read` | READY |
| GET | `/api/security/incidents` | `incidents.read`, integrated | READY |
| PATCH | `/api/security/incidents/{id}` | `incidents.update`, integrated | READY |
| GET | `/api/security/alerts` | `incidents.read`, integrated SSE | READY |
| GET | `/api/security/models` | `incidents.read`, integrated configuration | READY |
| GET | `/api/security/models/health` | `incidents.read`, integrated contract probes | READY |
| — | Invite, offboarding via identity provider, and global membership discovery | No API | NOT IMPLEMENTED |
| — | Live deployment with five trained engines | Requires teammate services | IN PROGRESS |

Workspace creation is blocked over HTTP because no platform identity or
privileged provisioning service exists. The operator-only
`scripts/create-organization.js` command requires the distinct migration
role. A workspace update renames a tenant-local profile without changing its
slug or cross-schema directory. Tenant Admin credentials cannot provision
organizations. Membership routes are aliases for current-tenant user
management. They preserve last-admin protection, version checks and session
revocation. They do not grant access to another organization's account.

## Payload and pagination rules

- Chat accepts `{message, mode?}`, with mode `enterprise` by default
  and a 500-character message limit. General Chat requires an enabled
  provider. Enterprise Chat supports English search. Both preserve
  deterministic scanning and RBAC. A 200 may contain no citation.
- History requires `mode=general|enterprise`. With neither `limit` nor
  `cursor`, the legacy response remains `{history:[...]}`, up to 100.
  Use `limit=25` (range 1–100) for `{history,nextCursor}`. Send the
  opaque cursor unchanged with the same mode. A null cursor ends the list.
  Sorting is descending by timestamp and UUID. Ownership, source scopes,
  archived status and retention are checked on every page.
- Users support `after` (email cursor), `search` (literal case-insensitive
  email substring), `role`, `status=active|suspended`, and `limit=1..100`.
  Preserve the same filters while paging with `nextAfter`. URL-encode email
  path parameters. PATCH and password resets use the record's `version`.
- Admin user and workspace member creation and password reset share the active
  backend policy. The default and production minimum is 16 characters. The
  minimum is 4 only for the isolated hackathon demo with `NODE_ENV=development`
  and `TRUSTGATE_PASSWORD_POLICY=demo`. Both cap passwords at 256 UTF-8 bytes
  and accept letters, digits and other characters. Invalid new passwords
  return `400 INVALID_CREDENTIALS_FORMAT` with the active limits. Existing
  passwords supplied for sign-in or reauthentication remain subject to the
  existing nonempty and byte-length validation.
- MFA status returns `enabled`, `enrollmentPending`, and
  `recoveryCodesRemaining`. Confirm and regenerate return codes once and
  revoke all tenant-account sessions. Prompt for re-login after success.
  Never persist or log the codes. Regeneration requires an unused TOTP,
  so a just-used login code may require waiting for the next 30-second step.
- Upload is multipart with `file`, `title`, `accessLevel`. Send PDF,
  DOCX or XLSX up to 5 MiB. Uploads are pending until the worker clears them.
  Archive first, then confirm irreversible deletion in the UI before DELETE.
  An active document returns `409 DOCUMENT_ACTIVE`. Hardened scope updates
  require the current `version` or the Vault entry's `scopeVersion` sent as
  `version`. A stale edit returns 409 and requires a refresh.
- SSE sends `incident` events plus heartbeat comments. Use
  `EventSource(url,{withCredentials:true})`. Resume via Last-Event-ID.
  There is a 15-stream process cap. A permission change or store outage
  may close the stream.

Errors are JSON `{code,message,security?}`. Common statuses are 400
invalid input, 401 session/credentials/factor required, 403 permission or
input security block, 404 missing record, 409 stale edit or mandatory
model review, 413 oversized body, 415 wrong media type, 422 unsupported
demo topic, 428 missing scope version, 429 rate limit or cooldown, 502
provider/output failure, and 503 unavailable dependency. Use the code
for branching. Use Retry-After when present. Keep raw errors out of logs.

## Internal model contracts and combined decisions

| Model ID | Stage(s) | Input | Finding type | Requirement |
| --- | --- | --- | --- | --- |
| injection_jailbreak | input, retrieval, output | Text | PROMPT_INJECTION, JAILBREAK | Advisory English V4 |
| phishing | input, retrieval, output, document | Text | PHISHING | Advisory |
| behavioral | behavior | Four server-generated 5-minute counters | BEHAVIORAL_ANOMALY | Advisory |
| dlp | input, retrieval, output, document | Text | SENSITIVE_DATA | Mandatory |
| document_rag | retrieval, document | Text | DOCUMENT_INJECTION, RAG_POISONING | Mandatory |

Text is 1–1,000 Unicode characters. Behavior input includes nonnegative
`requests_5m`, `failed_logins_5m`, `denied_requests_5m`, and
`documents_accessed_5m`. Every response echoes schema version, request ID,
and model ID, with a pinned model version, integer risk 0–100, up to 128
findings, confidence 0–1 and nonnegative latency. Text spans use half-open
Unicode code-point offsets. DLP spans are required. Behavioral spans are
forbidden. V4 supplies `X-TrustGate-Decision`. The backend validates all
responses and caps each parallel stage at 1.5 seconds with 20 concurrent
model calls. Model endpoint selection is deployment-only. The client accepts
literal loopback endpoints and private HTTPS services whose resolved IPv4
addresses are explicitly pinned. It connects to a validated address and
verifies the approved hostname or IP in the certificate. Private and
production endpoints require a per-service `X-API-Key`. Keys, URLs and
upstream error details stay internal. Redirects and unauthorized destinations
fail as unavailable inspection. [Configuration and rotation](MEMBER04_MODEL_NETWORKING_HANDOVER.md).
Authenticated health checks exercise every applicable stage with synthetic
inputs under one shared 1.5-second deadline. A ready health result reports
the largest model-reported latency across the stages. Production integrated
API and Vault scan/watch require `TRUSTGATE_COMBINED_AI=1`.

Combined Risk `security.schemaVersion="1.0"` contains an aggregate
`decision` and ordered `stages`. Each stage has `stage,decision,reason,models`.
Per-model results have `modelId,mandatory,status` plus version, risk score,
latency, disposition and safe findings on success. No raw text or offsets
are exposed. Do not interpret an advisory REVIEW as a mandatory rejection.

ALLOW means no actionable signal. WARN includes advisory uncertainty,
an advisory outage, or masking. Mandatory REVIEW prevents generation or
release, with 409 for unresolved review and 503 for unavailable inspection.
BLOCK preserves deterministic denials and applies the configured mandatory
document-risk policy. DLP masks accepted text before cloud egress. A document
kept pending or rejected never becomes readable. Model results cannot grant
permission or replace auth checks.

## Limits and operations

JSON bodies are limited to 8 KiB. Header timeout is 10 seconds and request
receipt timeout is 15 seconds. Model stage limits are separate from provider
timeouts. PostgreSQL rate limits use one-minute client/account/tenant
budgets. Login is 30/8/240; MFA 25/10/240; chat 60/30/480; scanner 40/20/360;
upload 12/6/90; admin 90/60/480. An edge client also has 240 requests/minute.
Only explicitly trusted proxies influence client address. Failed mandatory
services are never replaced with keyword models.

See the [Member 02 handover](MEMBER02_BACKEND_HANDOVER.md) for startup and
integration flows and [data retention](data-retention.md) for database
deletion and backup behavior.
