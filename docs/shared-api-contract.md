# TrustGate AI - Shared API Contract v1.0

Team: ROOTx
Baseline: 28c4765
Owner: Member 01

## 1. Connection

- Local backend: http://127.0.0.1:3000
- Local frontend: http://127.0.0.1:5173
- Content-Type: application/json
- Authentication: HttpOnly session cookie
- Frontend: credentials include / withCredentials true
- Never store session tokens in frontend storage.

## 2. Access Control

| Role | Public | Employee | Confidential |
|---|---|---|---|
| Intern | Yes | No | No |
| Employee | Yes | Yes | No |
| Admin | Yes | Yes | Yes |

Required department and project scopes must also match.
The backend is the final authorization authority.
AI models cannot override permissions.

## 3. Existing API Endpoints

| Method | Endpoint | Access |
|---|---|---|
| GET | /health | Public |
| POST | /api/auth/login | Public |
| GET | /api/auth/me | Authenticated |
| POST | /api/auth/logout | Session |
| POST | /api/chat | Authenticated |
| POST | /api/chat/reset | Authenticated |
| POST | /api/security/scan | Authenticated |
| GET | /api/documents | Authenticated |
| GET | /api/vault/documents | Admin |
| POST | /api/vault/documents | Admin |
| PATCH | /api/vault/documents/:id | Admin |
| POST | /api/vault/documents/:id/archive | Admin |
| POST | /api/vault/documents/:id/scopes | Admin |
| GET | /api/admin/account-scopes | Admin |
| POST | /api/admin/account-scopes | Admin |
| GET | /api/audit | Admin |
| GET | /api/security/incidents | Admin |
| PATCH | /api/security/incidents/:id | Admin |
| GET | /api/security/alerts | Admin |

## 4. Authentication

Login request:
{"email":"intern@trustgate.example","password":"<password>"}

Login and session response:
{"user":{"email":"intern@trustgate.example","role":"intern"}}

Logout and chat reset return HTTP 204.

## 5. Existing Secure Chat

Request:
{"message":"What are the office hours?"}

Response:
{"answer":"Example answer","source":null,"sources":[]}

Optional warnings:
{"warnings":[{"stage":"input","code":"SCANNER_WARNING","threats":["EMAIL"]}]}

Current chat input limit: 500 characters.

## 6. Planned Chat Upgrade

Proposed request:
{"message":"Hello","mode":"general"}

Supported modes:
- general
- enterprise

Missing mode defaults to enterprise for compatibility.

General mode must not access private company documents.
Enterprise mode retrieves only authorized and screened sources.
Both modes require input and output security checks.

This mode field is planned, not supported by the current server.

## 7. Document Vault

Upload: multipart/form-data
Fields: title, accessLevel, file

Supported formats: PDF, DOCX, XLSX
Maximum size: 5 MiB

Scan states:
- pending_scan
- clean
- rejected

Only clean, non-archived, authorized documents may be retrieved.

Scope example:
{"scopes":[{"kind":"department","value":"engineering"}]}

## 8. Existing Prompt Scanner

Request:
{"prompt":"Contact demo@example.com"}

Response fields:
- risk_score: integer 0-100
- risk_level: LOW, MEDIUM, HIGH, CRITICAL
- decision: ALLOW, WARN, BLOCK
- threats: array of category strings
- masked_prompt: string

Current scanner input limit: 1000 characters.

## 9. Existing Error Format

{"code":"ACCESS_DENIED","message":"Permission denied."}

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Authentication required or failed |
| 403 | Access denied or prompt blocked |
| 404 | Resource not found |
| 429 | Rate limit or chat cooldown |
| 502 | Answer provider failure or blocked answer |
| 503 | Required service unavailable |

## 10. Five Planned Custom AI Models

| Model ID | Owner | Purpose |
|---|---|---|
| injection_jailbreak | Member 01 | Prompt injection and jailbreak |
| phishing | Member 02 | Phishing messages and URLs |
| behavioral | Member 02 | Abnormal account activity |
| dlp | Member 03 | Sensitive data detection |
| document_rag | Member 04 | Document injection and RAG threats |

All five models must be independently trained by ROOTx.
No ready-made trained security model weights.

## 11. Security Decision Policy

- Backend policy has final authority.
- Required model timeout or failure must fail closed.
- Invalid model responses must be rejected.
- Hard permission denials cannot be overridden by AI.
- Sensitive values must be masked before cloud AI calls.
- Required checks must finish before releasing an answer.
- Model scores are signals, not authorization decisions.
- Never log passwords, tokens or raw sensitive prompts.
- Do not send private company data through General Chat.

## 12. Team Integration Rules

- Existing endpoints remain backward compatible.
- New contracts must be agreed before dependent work.
- Frontend may develop using contract-based mock responses.
- Mock results must never be presented as real detections.
- Model services are internal, not public browser APIs.
- Every feature requires tests before merge.
- Never commit credentials or real confidential datasets.
- Each member works on a separate feature branch.

## 13. Implementation Status

Existing endpoints are based on the integrated baseline.
General Chat, five custom models and their orchestration
are planned upgrades, not completed features.

Machine-readable model schemas will accompany this contract.

## 14. Internal Model Service Contract

Planned private endpoints:
- POST /v1/predict
- GET /health

Each model service uses the shared request and response schemas.
These endpoints are not public browser APIs.

Model-specific threat categories and processing stages must
pass the checks in contracts/check_contracts.py.

DLP findings must include start and end positions.
Positions are zero-based Unicode code-point offsets.
The end position is exclusive.
Overlapping sensitive spans must be merged before masking.
Behavioral findings must not contain text spans.

The backend must verify response identity, model version,
schema version and model-specific findings.

## 15. Risk and Failure Policy

The proposed combined score is the maximum applicable
model or rule-based risk score, not an average.

Risk bands:
- 0-24: LOW
- 25-49: MEDIUM
- 50-74: HIGH
- 75-100: CRITICAL

Default decisions: LOW=ALLOW, MEDIUM=WARN,
HIGH/CRITICAL=BLOCK.

Authorization denials and mandatory security blocks
override scores. Instruction-related WARN results
must retain the existing chat blocking policy.

All required DLP masking must happen before cloud calls,
regardless of score.

Required service failures, timeouts, invalid responses
and failed masking must prevent unsafe processing.
Never substitute a fake successful model response.

Proposed service errors: HTTP 400 for invalid requests,
503 for unavailable models, 504 for inference timeout.
Return generic error codes without sensitive input.

Model time budgets and calibrated thresholds will be
verified during integration and performance testing.

These contracts do not implement live inference.

## 16. Persistent Chat History (Task 06)

Integrated PostgreSQL mode only.

- GET `/api/chat/history?mode=general` or `?mode=enterprise`: returns `{ "history": [...] }` for the authenticated account, newest 100 readable turns.
- Each entry: `{ "id": "<uuid>", "mode": "general", "question": "Hello", "answer": "Hi", "sourceIds": [], "createdAt": "<ISO timestamp>" }`.
- DELETE `/api/chat/history/:id`: owner only; 204 deleted, 404 missing or not owned.
- Chat response adds `historyId`: UUID for saved turns or null for skipped turns.
- `HISTORY_UNAVAILABLE` (503) means history storage is unavailable; authorization changes may return `ACCESS_DENIED` (403).
- No client-specified account/role. No cross-account Admin history access. Enterprise history permissions are revalidated.
- Flagged or masked content and source-less enterprise replies are not saved. Reset clears context only; stored entries are not passed to the provider.
- Frontend and live DB validation are pending. This is per-turn history, not multi-thread conversation management.
