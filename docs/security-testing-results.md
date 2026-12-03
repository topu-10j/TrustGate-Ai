# Member 03 Security Testing Results

Run date: 2026-12-04
Branch: `security/member3`

## Results

| Check | Command/environment | Result |
|---|---|---|
| Python tests and security coverage | `security-engine/.venv/Scripts/python.exe -m pytest -q --cov=security --cov-report=term-missing --cov-report=html` | **149 passed**. Security package: **302 statements, 0 missed, 100%**. HTML report regenerated under ignored `security-engine/htmlcov/`. |
| Existing dataset helper tests | Included in the Python run; focused run of `tests/test_dlp_dataset.py` | **13 passed** in the focused run. The existing helper reports the current dataset is insufficient for holdout splitting; dataset/model deliverables are Member 04-owned and require owner review. |
| Backend integration | `node --test test/integrated-backend.test.js` from `TrustGate-backend` | **15 passed**, including NID/email masking and retrieved-injection rejection using the production scanner subprocess. |
| Focused auth/session-store tests | `node --test test/login.test.js test/postgres-sessions.test.js` from `TrustGate-backend` | **11 passed**, including two-server shared session/revocation and login-limit cases, adapter SQL guards, and fail-closed storage errors. |
| Full backend suite | `npm.cmd test` from `TrustGate-backend` | **74 passed**, 0 failed, 0 skipped. |
| Frontend tests | `npm.cmd test` from `frontend` | **16 passed**, 0 failed, 0 skipped. |
| Frontend production build | `npm.cmd run build` from `frontend` | Passed. Vite emitted a bundle-size advisory: the minified JS chunk is about 802 kB. |
| Frontend production dependency audit | `npm.cmd audit --omit=dev` | **0 vulnerabilities**. |
| Backend production dependency audit | `npm.cmd audit --omit=dev` | **0 vulnerabilities**. |
| DLP dataset aggregate audit | `python dlp_dataset.py` from `security-engine` | 3 rows, 3 unique, 0 duplicates, label counts 0:1/1:2, split not ready. |
| Whitespace validation | `git diff --check` / `git diff --cached --check` before commits | Passed for the implementation and regression-test changes. |

The shared PostgreSQL auth-state fix and tests are committed as
`b7fc31594b55f3bc9b1ed84cc22d076f81a069c0`. The PostgreSQL session adapter was
tested with SQL/query fixtures; a live database run was unavailable.

## Covered security behaviors

- Existing English injection, jailbreak, suspicious-instruction, risk-scoring,
  input-validation, and masking regression tests remain passing.
- Selected Bangla active override, jailbreak, and unauthorized-disclosure
  phrases are detected; tested educational quotes are not flagged.
- NFKC compatibility forms and invisible Unicode format controls are normalized
  for detection. This normalization does not rewrite user text sent onward.
- Context-labelled 10-, 13-, and 17-digit Bangladesh NID values are masked;
  unlabelled numeric strings are left unchanged.
- The production scanner masks NID/email values before retrieval/provider
  boundaries and masks a returned email before it reaches the client.
- Retrieved prompt-injection fixture content is removed before model-provider
  invocation.
- Existing backend tests cover role permissions, login/session expiration,
  bounded login attempts, origin rejection, parameterized account/scope
  queries, audit privacy, upload limits/signatures, scanner failure behavior,
  and access scopes.
- PostgreSQL-backed login mode now uses shared session and rate-limit tables.
  Session tokens are stored as SHA-256 hashes, and chat revision updates use a
  compare-and-set guard so a slow answer cannot undo a concurrent reset.

## Not verified

- No live PostgreSQL, Gemini/OpenAI provider, SIEM, threat-intelligence feed,
  public deployment, reverse proxy, or production antivirus run was exercised
  here.
- Backend PostgreSQL tests use controlled query fixtures; they are not a live
  database security assessment.
- The new PostgreSQL session adapter and multi-instance wiring are covered with
  SQL/query and shared-store fixtures, but a live PostgreSQL integration run
  was unavailable.
- Frontend tests are Node unit tests; no browser E2E run was performed.
- Pattern tests do not establish measured false-positive or false-negative
  rates. The DLP dataset is too small and lacks documented label semantics for
  model evaluation.
- No formal compliance certification or production-readiness conclusion is
  made.
- Member 03 will not extend the existing DLP dataset helper or create a model,
  training pipeline, benchmark, or inference service. Await Member 04's
  implementation/API contract for integration validation.
