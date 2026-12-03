# Member 03 Security Roadmap

Assessment date: 2026-12-04
Branch: `security/member3`
Scope: local repository review and authorized local test suites. No remote
systems were probed.

## Status key

- **COMPLETE** — the scoped local deliverable has implementation and executed
  verification.
- **PARTIAL** — useful controls/tests exist, but the full roadmap objective is
  not verified or implemented.
- **BLOCKED** — safe completion needs data, policy, integration details, or
  infrastructure that is not present.
- **HANDOFF** — owned by Member 04; Member 03 awaits the actual implementation
  and API contract, then will validate security-engine compatibility.
- **NOT RUN** — no rehearsal or external validation was performed.

## Task register

| # | Task | Status | Implementation / evidence | Files, tests, and commit | Limitations |
|---:|---|---|---|---|---|
| 1 | Source AI review and baseline | PARTIAL | Inventoried the 109 tracked repository files, reviewed security-critical engine/backend/frontend paths, and reran all available suites. | `git ls-files`; Python, backend, frontend test suites; see [testing results](security-testing-results.md). | Not a line-by-line audit of every tracked file or a formal independent review. |
| 2 | Threat model and vulnerability assessment | COMPLETE | Recorded assets, trust boundaries, threat actors, existing controls, and residual risks. | [Threat model](security-threat-model.md), [assessment](security-assessment-report.md); documentation commit is visible in `git log`. | Local code/test evidence only; no deployed environment assessment. |
| 3 | Existing Python engine upgrade | PARTIAL | Added contextual Bangladesh NID masking, Unicode detection normalization, and selected Bangla instruction patterns. | `security-engine/security/`; `tests/test_security.py`; 100% statement coverage; commit `61324b794fa6e78620fe5e64817b6bc08b561eca`. | Heuristic coverage remains intentionally limited. |
| 4 | Advanced prompt-injection protection | PARTIAL | Added selected Bangla override phrases and NFKC/format-control normalization; active and educational cases are tested. | `injection_detector.py`, `text_normalization.py`, `test_security.py`; commit `61324b794fa6e78620fe5e64817b6bc08b561eca`. | Not a model-based detector; paraphrases and many encodings remain unhandled. |
| 5 | Advanced jailbreak protection | PARTIAL | Added selected Bangla safety-bypass patterns and the same detection-only Unicode normalization. | `jailbreak_detector.py`, `text_normalization.py`, `test_security.py`; commit `61324b794fa6e78620fe5e64817b6bc08b561eca`. | Coverage is not exhaustive and confidence values are heuristic, not calibrated. |
| 6 | Bangla and English threat detection | PARTIAL | English rules remain; specific Bangla injection, jailbreak, and suspicious-disclosure examples now have positive and educational-quote tests. | `injection_detector.py`, `jailbreak_detector.py`, `security_engine.py`, `test_security.py`; commit `61324b794fa6e78620fe5e64817b6bc08b561eca`. | No native-speaker corpus or broad language evaluation is available. |
| 7 | Obfuscated prompt detection | PARTIAL | NFKC handles compatibility-width forms; Unicode format-control characters are removed for matching only. | `text_normalization.py`, detector tests; commit `61324b794fa6e78620fe5e64817b6bc08b561eca`. | No homoglyph, spelling-variation, or arbitrary punctuation/encoding model. |
| 8 | Sensitive data masking improvement | PARTIAL | Context-labelled Bangladesh NID values of supported lengths are masked as `OTHER_SENSITIVE_DATA`; unlabelled numeric strings are left unchanged. | `sensitive_data.py`, `test_security.py`, backend provider-boundary test; commits `61324b794fa6e78620fe5e64817b6bc08b561eca` and `56d0e644144da6b4fbccf731df87a3adac057c71`. | Does not establish validity of an NID and does not cover every country's identity formats. |
| 9 | Custom DLP dataset | HANDOFF | Member 04 owns dataset creation. Member 03 will not create or expand a dataset. The tracked CSV currently has 3 examples; an audit helper added in commit `61324b794fa6e78620fe5e64817b6bc08b561eca` predates this ownership clarification and needs Member 04 review. | Existing `security-engine/datasets/dlp_dataset.csv` and `dlp_dataset.py`; no new dataset work. | Await Member 04's approved data, label definitions, provenance, and handoff. |
| 10 | Dataset cleaning and labeling | HANDOFF | Member 04 owns cleaning and labeling. Member 03 will not extend or duplicate those deliverables; the previously committed helper is disclosed for owner review. | Existing `dlp_dataset.py` and tests in commit `61324b794fa6e78620fe5e64817b6bc08b561eca`; no new work. | Await Member 04's data contract and decision on the existing helper. |
| 11 | Custom DLP model architecture | HANDOFF | Member 04 owns model architecture; Member 03 will validate security-engine compatibility after handoff. | No Member 03 model implementation. | Await Member 04's actual model/API contract. |
| 12 | Random-weight model training | HANDOFF | Member 04 owns training. Member 03 did not train or recreate a model. | No Member 03 training implementation. | Await Member 04's training artifact and reproducibility details. |
| 13 | Model evaluation and benchmark | HANDOFF | Member 04 owns evaluation and benchmarking. No model metrics are claimed here. | No Member 03 benchmark. | Await Member 04's actual evaluation report and test fixtures. |
| 14 | DLP model inference API | HANDOFF | Member 04 owns the DLP inference API. Existing `/api/security/scan` remains the separate deterministic security scanner. | `prompt_scanner.py` and backend scanner tests are not a learned-model API. | Await Member 04's API contract; then validate authentication, errors, result schema, and scanner compatibility. |
| 15 | Internal threat protection | PARTIAL | Existing role/access controls, account scopes, audit trail, incident handling, and prompt-block cooldown are covered by tests. | Backend auth, policy, Vault, and incident tests; no new implementation commit. | No insider-behavior analytics or independent identity provider. |
| 16 | External threat protection | PARTIAL | Existing host/origin restrictions, bounded requests, authentication, shared PostgreSQL login throttling, and upload scanning gates are tested locally. | `deployment.js`, `server.js`, `postgres-sessions.js`, `vault-upload.js`, `vault-worker.js`; backend suite. | No WAF, production perimeter, general API rate limiting, or live deployment tested. |
| 17 | Threat intelligence integration | BLOCKED | No feed or provider was configured. | No integration commit. | Source, licensing, trust, update cadence, and fail-safe policy are unspecified. |
| 18 | SIEM integration | BLOCKED | Existing audit/incidents remain local application storage. | No integration commit. | No SIEM destination, event schema, credentials, or delivery policy is configured. |
| 19 | Automated incident response | PARTIAL | Confirmed blocks create incidents; repeated block handling can impose a chat cooldown. | Backend integrated incident/cooldown tests. | No external response playbooks or operational on-call workflow tested. |
| 20 | Suspicious account suspension | BLOCKED | No automatic account suspension was added. | No implementation commit. | Requires a reviewed, authorized policy and appeal/manual-review workflow; automatic suspension is unsafe without them. |
| 21 | Combined AI engine validation | COMPLETE | Python scanner is exercised through backend retrieval/provider boundaries for masked NID/email data and retrieved prompt injection. | Python suite; backend integration suite; commit `56d0e644144da6b4fbccf731df87a3adac057c71`. | Local fixtures only; does not validate provider behavior on a live cloud endpoint. |
| 22 | SQL injection testing | PARTIAL | Existing tests assert parameterized PostgreSQL lookups/scopes and safe account query behavior. | `postgres-accounts.test.js`, `backend-review-fixes.test.js`. | No live database penetration test was run in this task. |
| 23 | XSS testing | PARTIAL | Existing frontend tests cover printable HTML escaping and spreadsheet formula injection. | `frontend/tests/export-utils.test.js`; frontend suite. | No browser-based DOM/XSS assessment or third-party content review. |
| 24 | CSRF testing | PARTIAL | Tests reject untrusted login/logout origins; cookie uses `HttpOnly`, `SameSite=Strict`, and exact-origin CORS. | `login.test.js`, `server.test.js`. | No browser-based cross-site scenario test or production proxy test. |
| 25 | IDOR and broken access control | PARTIAL | Role-gated routes, private document queries, account scopes, and denied access cases are tested. | Backend `server.test.js`, `vault.test.js`, account/scope tests. | No exhaustive object-ID fuzzing or live PostgreSQL access review. |
| 26 | Brute force and rate limits | PARTIAL | PostgreSQL-backed mode uses an atomic shared login-attempt counter across instances; default demo/local login retains its process-local limiter. | `postgres-sessions.js`, `server.js`, `login.test.js`, `postgres-sessions.test.js`; focused auth/store tests **11 passed**, full backend **74 passed**; commit `b7fc31594b55f3bc9b1ed84cc22d076f81a069c0`. | Counter keeps the existing global 8-attempt/60-second policy; a live PostgreSQL run was not available. |
| 27 | Session security and privilege escalation | PARTIAL | PostgreSQL-backed sessions are shared across instances; only a SHA-256 token hash is stored. Expiry, logout/revocation and compare-and-set chat revision updates are covered. | `postgres-sessions.js`, `server.js`, `alert-stream.js`; backend tests; commit `b7fc31594b55f3bc9b1ed84cc22d076f81a069c0`. | Demo and JSON local-login modes remain process-local; no MFA. Live PostgreSQL validation remains pending. |
| 28 | Multi-tenant isolation | PARTIAL | Account/document scopes and role-aware PostgreSQL query construction are tested. | `postgres-vault.js`, `document-scopes.js`, Vault/scope tests. | Real multi-tenant database deployment was not available for verification. |
| 29 | Malicious file upload testing | PARTIAL | Size/type/signature checks, private temp copies, scanner failure handling, and no-extraction-on-rejection are covered. | `vault-upload.js`, `vault-worker.js`, Vault/Defender tests. | Current test run used fixtures; no live antivirus or malicious sample was run. |
| 30 | RAG poisoning testing | COMPLETE | A retrieved instruction-injection fixture is rejected by the production scanner before provider invocation. | `integrated-backend.test.js`; commit `56d0e644144da6b4fbccf731df87a3adac057c71`. | One known-pattern test does not establish resistance to all poisoned documents. |
| 31 | AI data leakage testing | PARTIAL | Tests verify live-key, NID, and email masking at retrieval/provider/response boundaries. | Python sensitive-data tests and backend integration tests; commits `61324b794fa6e78620fe5e64817b6bc08b561eca` and `56d0e644144da6b4fbccf731df87a3adac057c71`. | Only supported formats and local fake providers were exercised. |
| 32 | Privacy and compliance review | PARTIAL | Data minimization, prompt/audit handling, and sensitive-value masking are documented; no formal compliance claim is made. | [Assessment](security-assessment-report.md), [DLP report](dlp-model-report.md). | No legal review, DPIA, retention schedule, or certification evidence. |
| 33 | False-positive/false-negative analysis | PARTIAL | Added benign educational Bangla quotes, unlabelled-number negative case, and active-threat positives. | `security-engine/tests/test_security.py`; 100% statement coverage. | No representative labeled corpus, so rates cannot be calculated. |
| 34 | Final security regression testing | COMPLETE | Python, backend, frontend suites and frontend production build were rerun; backend rerun after TG-02 changes. | [Testing results](security-testing-results.md); docs and code commits are visible in `git log`. | No live integrations were part of the final local run. |
| 35 | Security assessment report | COMPLETE | Findings, limitations, and verification boundaries are recorded. | [Security assessment](security-assessment-report.md); documentation commit visible in `git log`. | Assessment is not a formal third-party penetration test. |
| 36 | Live attack demonstration rehearsal | NOT RUN | Existing README contains a safe local demo walkthrough. | Root `README.md`; no rehearsal performed in this execution. | Requires a controlled browser/database setup and human operator. |

## Current verified commits

- `8a45f8b15802411e974db78a7f07a12b2afa253a` — selected live API-key masking.
- `1bfcc941c78e5691e61e8613d598ebc11db002bc` — block suspicious-instruction warnings.
- `be2471618dc8768ab4cbd1733a8ef3a68ad75341` — live API-key backend integration test.
- `61324b794fa6e78620fe5e64817b6bc08b561eca` — Bangla/Unicode detection, NID masking, DLP dataset validation.
- `56d0e644144da6b4fbccf731df87a3adac057c71` — backend DLP/RAG boundary regressions.
- `b7fc31594b55f3bc9b1ed84cc22d076f81a069c0` — PostgreSQL-shared sessions and login throttling.

## Next actions

1. Receive Member 04's actual dataset/model/inference contract and validate
   only its integration with the Member 03 security engine. Ask Member 04 to
   review the existing audit/split helper before any further DLP work.
2. Select a SIEM/threat-intelligence provider and approved event schemas,
   retention, retry, and secret-management requirements before integration.
3. Decide and document a human-reviewed account suspension policy before any
   suspension automation.
4. Validate deployments on the actual PostgreSQL, HTTPS proxy, browser, model
   provider, and antivirus configuration, including concurrent sessions and
   login throttling across separate backend processes.
