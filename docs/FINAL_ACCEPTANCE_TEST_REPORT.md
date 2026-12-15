# Final acceptance test report

## Scope and counts

Final checkpoint used Compose project `trustgate-final-checkpoint`, separate subnets, an isolated database volume, synthetic accounts and ephemeral TLS credentials. The frontend used port `18443`. Existing projects and volumes were left untouched. The evidence below counts **26 PASS, 1 FAIL, 3 BLOCKED and 4 NOT TESTED** as grouped checks. Historical results are excluded from those totals.

| # | Status | Check and observation |
| ---: | --- | --- |
| 1 | PASS | Compose configuration validated and defines 11 services. Only frontend publishes a host port. |
| 2 | PASS | Fresh builds succeeded for the frontend, backend, five model images and Threat Intelligence. The two advisory packages were rebuilt after narrowing their Docker contexts. |
| 3 | PASS | A fresh PostgreSQL database accepted bootstrap, separate role passwords, account preparation, migration and grants. |
| 4 | PASS | Runtime PostgreSQL connected with the expected CA and hostname and refused plaintext. |
| 5 | PASS | The backend role lacked schema CREATE and access to Threat Intelligence tables. The feed role lacked schema CREATE and access to application accounts. |
| 6 | PASS | Approved artifact and metadata digests were checked. Fresh model images contained the exact approved metadata bytes. |
| 7 | PASS | V4 returned its version in a real Contract 1.0 HTTPS inference response. Missing/wrong key, untrusted CA and wrong hostname were rejected. |
| 8 | PASS | DLP passed the same five inference and transport checks. |
| 9 | PASS | Document/RAG passed the same five inference and transport checks. |
| 10 | PASS | Phishing passed the same checks after the restricted TLS key mount was fixed. |
| 11 | PASS | Behavioral passed the same checks after the restricted TLS key mount was fixed. |
| 12 | PASS | Authenticated Node model-health returned all five expected versions ready. |
| 13 | PASS | The frontend HTTPS certificate and hostname verified against the disposable CA with a separate Node client. Chrome used an isolated test browser context with temporary certificate-error handling. |
| 14 | PASS | Chrome signed in with a four-character demo password, restored on refresh with a Secure/HttpOnly/SameSite cookie, and logged out. |
| 15 | PASS | Live MFA enrollment revoked the prior session. A recovery code worked once and replay received 401. |
| 16 | PASS | A mutation from an unapproved Origin was rejected with HTTP 403. |
| 17 | PASS | Live authenticated scanning masked a synthetic email. |
| 18 | PASS | Enterprise greeting returned an answer. The backend-derived Behavioral stage completed successfully. |
| 19 | PASS | Stopping the disposable DLP service caused 503 and fail-closed inspection. Restart restored readiness. |
| 20 | PASS | Stopping disposable Phishing produced an explicit unavailable advisory result while inspection continued. Restart restored readiness. |
| 21 | PASS | Threat Intelligence rejected missing/wrong credentials, matched a synthetic domain and logged a redacted query record. |
| 22 | PASS | ClamAV downloaded and validated daily, main and bytecode signatures. The isolated worker's scanner reported daily revision 28212. |
| 23 | PASS | An approved synthetic DOCX passed antivirus and mandatory inspection, transitioned to clean and was indexed automatically. |
| 24 | PASS | A separate benign DOCX passed antivirus and extraction. A live DLP review decision kept the document pending, preserving the release gate. |
| 25 | PASS | An employee could not see the confidential document or open the Admin Vault API. |
| 26 | PASS | Five focused password regressions passed for the 4/16-character distinction, Unicode, UTF-8 limits, production configuration and account/session behavior. |
| 27 | FAIL | The new source-grounded Enterprise query returned HTTP 409 `MODEL_REVIEW_REQUIRED`, with no sources or history saved. This confirms the mandatory review gate and leaves successful grounded retrieval in this checkout unverified. |
| 28 | BLOCKED | General Chat returned HTTP 503 `GENERAL_CHAT_UNAVAILABLE`. There was no configured provider. |
| 29 | BLOCKED | External URLhaus and ThreatFox refresh required approved feed credentials. Synthetic authenticated lookup was verified separately. |
| 30 | BLOCKED | No approved external SIEM sink or credentials were available for delivery and redaction acceptance. |
| 31 | NOT TESTED | Hostile-positive prompt injection/jailbreak holdout and adversarial RAG coverage. |
| 32 | NOT TESTED | Fresh live two-tenant and cursor-pagination browser rerun. Earlier PostgreSQL/Chrome tenant and history evidence is preserved. |
| 33 | NOT TESTED | Full OCI-layer secret audit and formal sign-off of all 16 infrastructure checks; build-context allowlists and Git secret pattern checks were reviewed. |
| 34 | NOT TESTED | Production trust chain and credential rotation, and Vault queue deferral during a new synthetic upload with the mandatory service stopped. Earlier staging recorded worker outage behavior. |

The initial deployment reproduced an advisory model TLS key permission error and the first Chrome attempt used a mismatched automation selector. After repairing model startup and correcting the test selector, Chrome sign-in and all private model probes passed. The deployed mandatory model thresholds were preserved despite review decisions affecting the benign smoke queries.

### Focused diagnosis of Check #27 (`409 MODEL_REVIEW_REQUIRED`)

Direct inspection of `security-engine/inference_api.py` and `TrustGate-backend/src/model-orchestrator.js` against the approved `dlp-release-v1` artifact (`dlp_model.joblib`) confirmed there is no wiring or contract defect in the backend orchestrator. Because `dlp_model.joblib` is a 5-class classifier (`SAFE`, `PII`, `CREDENTIAL`, `FINANCIAL`, `CONFIDENTIAL`), `inference_api.py` computes `risk_score = round((1.0 - P(SAFE)) * 100)` whenever `label == "SAFE"` and `round(P(label) * 100)` for sensitive labels. On benign Enterprise queries/chunks where `P(SAFE) < 0.50` (for example `P(SAFE) = 0.2684` -> `risk_score = 73`), `model-orchestrator.js` enforces the mandatory `dlp.riskScore >= 50` review gate and returns HTTP `409 MODEL_REVIEW_REQUIRED` without releasing unverified retrieval or saving history. Per submission rules (no model retraining and no threshold weakening), this fail-safe review behavior is preserved as designed and live grounded retrieval remains a documented limitation.

Commands used include `node --test TrustGate-backend/test/password-policy.test.js`, `docker compose -p trustgate-final-checkpoint ... config --quiet`, `build`, `up -d --wait`, and authenticated HTTPS/API probes against the isolated project. The five API checks per model used benign synthetic inputs. No exploit payloads or external attack targets were used. See [system integration](FINAL_SYSTEM_INTEGRATION_REPORT.md) and the [deployment guide](../deploy/STAGING.md).

Earlier evidence includes seven live PostgreSQL security checks, the 73-test frontend suite and previous live browser verification. Those checks were preserved without unnecessary reruns. The archived Member 04 reports give historical staging evidence and do not establish current external provider, feed, SIEM or production acceptance.

## Takeover verification addendum

After taking over the uncommitted merge state before commit on `feat/final-system-integration`, the following unchanged-code checks were executed and observed passing directly:

- `TrustGate-backend` `npm test`: **158/158 passed** (0 failed, 0 skipped), including password-policy, MFA, RBAC, tenant isolation, Vault, orchestrator, and transport regressions.
- `frontend` `npm test`: **73/73 passed** (0 failed, 0 skipped).
- `frontend` `npm run build`: **Vite production build succeeded** (`dist/` generated in 6.22s).
- `security-engine/tests` (`pytest`): **139/139 passed** (0 failed).
- `ai-models/phishing-detection/tests` (unit/data/features/model suites; `test_api.py` requires container `jsonschema` and is covered by live acceptance checks #10 and #20): **3/3 passed**.
- `ai-models/behavioral-threat-detection/tests` (unit/data/features/model suites; `test_api.py` requires container `jsonschema` and is covered by live acceptance checks #11 and #18): **3/3 passed**.
- `contracts/check_contracts.py` (inside `trustgate-final-checkpoint-phishing-model` container): **14/14 Contract 1.0 checks passed**.
- SHA-256 verification of all five committed model weights and pinned LF metadata files: **8/8 matched** expected approved digests.
