# Application security test report

Baseline `f4600d7159f48b7cc847c9fd41b203506dc09b1a`. This checkpoint used real loopback HTTP handlers with disposable PostgreSQL 18 and synthetic accounts and records. The harness used its own loopback HTTP port and an empty database on loopback port 56589 under a dedicated role. Credentials and cryptographic keys were generated in process. No provider or deployment configuration was added.

## New execution

Run `node docs/security/verify-local-security.mjs` against a fresh isolated cluster on `127.0.0.1:56589`, initialized with the `trustgate_verify` role. The harness checks the role and absence of the application account table before bootstrapping. Run the holdout with `python -B docs/security/holdout/evaluate.py`. See [dataset provenance, checksum and confusion matrices](INDEPENDENT_SECURITY_EVALUATION.md).

**Seven live application checks passed, zero failed.** Seven open verification gates are listed separately below. The 200 scanner classifications are a different measurement and are excluded from the application check totals.

| Live check | Observed outcome |
| --- | --- |
| Authentication and incident access | Unauthenticated session, incident and alert requests returned 401. The ordinary employee's incident, alert and audit requests returned 403. |
| Tenant isolation and session invalidation | A protected workspace member read for another tenant returned 404. An authenticated workspace switch changed the session's organization, and the previous cookie returned 401. |
| Document scopes and saved history | Listing and the real retrieval query excluded the synthetic document without its scope. After granting membership, retrieval and saved history were visible. Removing membership hid both retrieval and the saved turn. The harness seeded a clean row to isolate permission enforcement from worker scanning. |
| Incident lifecycle and SSE | The real incident store recorded a synthetic event. An authenticated SSE client received it, the employee could not acknowledge it, and the authorized administrator could. This SSE client used Node HTTP, while the earlier integration report supplies the browser evidence. |
| Cooldown | Two synthetic block events recorded through the real store activated cooldown. A normal chat request returned 429 with `CHAT_COOLDOWN`. The store recorded the cooldown incident. This exercised enforcement after detection, with no attack payload. |
| Rate limiting | The real PostgreSQL limiter admitted eight account requests and denied the ninth across a concurrent batch. A separate tenant had an independent account budget. This used the limiter directly, so it does not add a live reverse-proxy or end-to-end HTTP rate-limit claim. |
| MFA and logout | Real enrollment invalidated the original session. Password-only login received a 401 challenge. One recovery code authenticated once and was rejected on replay. Logout made the replacement cookie unusable. |

## Earlier evidence and static review

- Member 03 recovery recorded 148 focused Python passes, 14 contract checks, 28 focused Node passes and six Node-to-Python checks. Those reports cover selected direct injection, jailbreak, Bengali and normalization cases, and scanner fail-closed handling. Those are historical development and regression results. [Recovery report](member03-recovery-report.md)
- Member 02 reported 73 frontend tests and real PostgreSQL-backed Chrome flows covering workspace switching, role-aware navigation, literal markup rendering, CSV download, incidents and logout. CSV formula neutralization, HTML escaping and unsafe URL handling had automated coverage. Model outage and Retry-After browser responses were controlled. Full browser regression was not repeated. [Frontend integration report](../MEMBER02_FRONTEND_INTEGRATION_REPORT.md)
- Prior staging recorded 12 live checks, including three configured models, mandatory DLP outage and recovery, private TLS, and an actual document-worker clean transition. That evidence belongs to the earlier approved staging run. [Staging integration report](../MEMBER01_MEMBER04_INTEGRATION_REPORT.md)
- Static policy review confirmed that document queries and history recheck current scope, identity and access level. Active document injection and RAG poisoning coverage does not follow from successful source authorization.

## Defects and release gates

This checkpoint confirmed no application security vulnerability requiring a code fix. No severity was assigned and no implementation or thresholds changed. The 75 masking misses are scoped in the evaluation report. The harness and frozen scanner evaluation provide repeatable evidence.

| Open verification | Status |
| --- | --- |
| Fresh active injection, jailbreak, obfuscation and document/RAG poisoning coverage | BLOCKED for this evaluation scope. Historical selected cases remain applicable within their documented limits. |
| Provider-backed General Chat | BLOCKED. The previous live frontend run returned `GENERAL_CHAT_UNAVAILABLE`. |
| Full five-model deployment, hosted Phishing and Behavioral services, and credential rotation | DELEGATED to Member 04. |
| Current deployment document-worker verification | BLOCKED pending the release deployment. Earlier staging has worker evidence. |
| Production HTTPS, infrastructure and authenticated browser acceptance | DELEGATED to Member 04, with application acceptance still pending. |
| Threat Intelligence | DELEGATED to Member 04. |
| SIEM | DELEGATED to Member 04. |

The working-tree change consists of the three security reports, roadmap status edits, the frozen holdout artifacts and the live verification harness. No application source changed. The isolated cluster was removed after the run. Production security acceptance remains open.
## Submission checkpoint

The seven successful live PostgreSQL checks were carried forward. No live browser, application or model deployment tests were repeated. The scoped follow-up ran 60 new benign scanner controls and inspected all 75 previously missed spans with the mandatory DLP component. Those tests found 25 exact card spans, zero exact North American phone spans, and zero exact documentation IPv4 spans. They produced no evidence that mandatory DLP was bypassed. Hostile-input accuracy and current deployed enforcement remain open. No application or model code changed.
