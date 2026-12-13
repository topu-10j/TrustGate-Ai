# Privacy and Compliance Limitations

## Implemented or documented controls

- Browser API client uses the authenticated backend with HttpOnly-cookie
  credentials; it does not persist session tokens in JavaScript storage.
- The scanner subprocess receives a restricted environment rather than the
  full backend environment.
- The deterministic Python scanner does not log prompts or make network calls
  by default. Its legacy hosted client is separately opt-in and must remain
  disabled in production.
- The shared contract and Member 01 report describe tenant-derived scope,
  role checks, MFA/session handling, retention, archive/delete lifecycle,
  model egress controls, and sanitized audit/incident behavior.
- Selected prompt secrets are masked. This is not a complete DLP or PII
  guarantee.

## Not established

- No GDPR, ISO 27001, SOC 2, or other formal certification is claimed.
- This task did not inspect a live deployment, cloud egress, production secret
  store, PostgreSQL backup/restore, or retention scheduler.
- Live model services, private-network TLS, endpoint pins, and rotation have
  not been independently verified here.
- Member 01's report identifies a restore rehearsal, production HTTPS/browser
  pass, live service dependencies, and other deployment checks as outstanding.

Private prompts, documents, credentials, MFA secrets, and raw model findings
must not be sent to unapproved external services. Formal privacy/compliance
review and deployment-owner evidence remain necessary.

## Credential hygiene scan

A local heuristic scan of tracked text files searched for common provider-token
formats and quoted secret assignments. It printed no values. All reported
matches were in test files and are test/example candidates, not confirmed
credentials:

| File | Candidate line(s) |
|---|---|
| `TrustGate-backend/test/access-admin.test.js` | 19 |
| `TrustGate-backend/test/backend-completion.test.js` | 34 |
| `TrustGate-backend/test/integrated-backend.test.js` | 225, 243 |
| `TrustGate-backend/test/login.test.js` | 14 |
| `TrustGate-backend/test/organization-mfa.test.js` | 58 |
| `TrustGate-backend/test/persistent-sessions.test.js` | 15, 65 |
| `TrustGate-backend/test/postgres-accounts.test.js` | 8 |
| `TrustGate-backend/test/postgres-audit.test.js` | 22 |
| `TrustGate-backend/test/slack-integration.test.js` | 72 |
| `security-engine/tests/test_model_api.py` | 223 |
| `security-engine/tests/test_security.py` | 460, 478, 548, 829 |

This heuristic is not a comprehensive secret scanner; the listed locations
require normal owner review. No live credential was confirmed. The only
frontend `VITE_` variable found is `VITE_API_BASE_URL` in
`frontend/.env.production.example:2`, `frontend/src/services/api.js:4`, and
`frontend/src/pages/Settings.jsx:17`; no VITE-prefixed secret-like variable
was found. The API client uses the authenticated backend with cookie
credentials and does not persist bearer/session tokens in browser storage.
