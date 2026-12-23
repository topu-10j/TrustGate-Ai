# Phase 1 Enterprise RAG and DLP report

**Disposition:** Check #27 remains open. The branch delivers a reproduction and security regression coverage. The evidence does not support clearing uncertain content with the current model.

## Root cause

Upstream `main` was verified at `169d9c97baef8020740fa0d8f82e4cebf60986c5`. The HTTP regression reproduced the reported `409 MODEL_REVIEW_REQUIRED` using the reported DLP result shape: score 73 and no findings. It exercised review separately at input, retrieval, and output. An independent Python replay loaded the checked-in DLP artifact with the pinned model dependencies. The artifact SHA-256 was `86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c`. The replay verified that the loader accepted those bytes against the local replay pin.

| Stage and synthetic sample | Class | Class confidence | API risk | API finding |
| --- | --- | ---: | ---: | --- |
| Input, “When does the office open?” | SAFE | 0.3323 | 67 | None |
| Retrieval, manual title and office-hours excerpt | PII | 0.2972 | 30 | Full-excerpt span, ML only |
| Output, “The office opens at nine.” | SAFE | 0.2879 | 71 | None |
| Input, “What does the manual say?” | SAFE | 0.2942 | 71 | None |
| Document, facilities-guide excerpt | CREDENTIAL | 0.3525 | 35 | Full-document span, ML only |
| Retrieval, synthetic email address | PII | 0.6472 | 90 | Precise regex span, finding confidence 0.90 |

The DLP model uses character TF-IDF and class-balanced logistic regression. The checked-in training/evaluation path reports classification metrics and does not fit a separate calibrator or validate operational probability calibration on representative RAG traffic. A five-way `SAFE` winner can have less than half the mass. For SAFE with no findings, the API uses the rounded complement of that score, and the orchestrator reviews at risk 50 or above. The non-SAFE branch uses the winning sensitive class score and emits a full span when it cannot localize the prediction. Regex spans force risk to at least 90. The replay shows that fixing only the SAFE review condition would still leave benign excerpts subject to full-span masking or document review.

## Security decision path

| Stage | Models and enforcement |
| --- | --- |
| Behavior | Behavioral is advisory. It receives bounded activity counts. |
| Input and follow-up | The deterministic scanner runs before model inspection. Injection/Jailbreak and Phishing are advisory in the orchestrator. Required DLP masks localized findings on the chat path, or requests review for an unresolved high score or explicit review/block verdict. |
| Retrieval | PostgreSQL filters by current access tier, saved scope membership, clean scan status and archival state. The backend scans the excerpts, then applies advisory Injection/Jailbreak and Phishing plus required DLP and Document/RAG. Document/RAG can block high-confidence threats or request review. Access is rechecked before provider egress. |
| Output | The generated answer passes the deterministic scanner plus advisory Injection/Jailbreak and Phishing and required DLP. Review withholds the response and history. Clean, authorized history saves bind the account and source IDs and enforce current permissions. |
| Vault intake | Antivirus and extraction precede windowed inspection by advisory Phishing and mandatory DLP and Document/RAG. Threat blocks reject the file. An outage, unresolved review, or DLP finding leaves it pending. Only clean documents are indexed. |

The orchestrator validates correlation, model version, response shape and span bounds. Masking uses Unicode code points and preserves line separators. Mandatory outages return HTTP 503 on chat and defer Vault release. An advisory signal alone can produce WARN. Tenant-specific handlers use the organization selected by authenticated routing. Existing tests cover RBAC, tenant overrides, cross-account history denial and revoked source access. The new regression covers an English Unicode query, rejection of mixed English/Bengali under the current language policy, and owner-bound citation history.

## Files changed

- `TrustGate-backend/test/model-orchestrator.test.js` adds the Check #27 reproduction and control cases for grounded HTTP 200 with citations, source permission revocation, required DLP outage, scanner denial and a Document/RAG block. The HTTP test uses model and storage fixtures.
- `docs/finalization/PHASE1_RAG_DLP_REPORT.md` records the replay, test results and remaining acceptance work.

## Validation

| Check | PASS | FAIL | BLOCKED | Result |
| --- | ---: | ---: | ---: | --- |
| Backend Node suite | 159 | 0 | 0 | Full suite exited 0. The final owner and multilingual assertions were additionally rerun in the targeted test, which passed. |
| Frontend Node suite | 73 | 0 | 0 | `npm.cmd test` exited 0. |
| Python security and Injection/Jailbreak suites | 144 | 4 | 0 | All four failures load legacy, v2 or v3 artifacts. Their checked-out bytes use CRLF while the committed model bytes use LF and the loaders verify byte-level pins. |
| Python Phishing suite | 6 | 0 | 0 | Passed after supplying test dependencies in an isolated temporary environment. |
| Python Behavioral suite | 6 | 0 | 0 | Passed after supplying test dependencies in an isolated temporary environment. |
| Shared contracts | 14 | 0 | 0 | `contracts/check_contracts.py` reported 14/14 with pinned contract dependencies. |
| DLP artifact replay | 1 | 0 | 0 | Six samples scored with the pinned inference dependencies. |
| Isolated Docker and live PostgreSQL acceptance | 0 | 0 | 1 | Docker Desktop's Linux engine pipe was unavailable. No Compose stack was started. |
| **Total** | **403** | **4** | **1** | Includes one artifact replay and one blocked integration run. |

The fixture's HTTP 200 proves the server can return authorized citations after successful inspection. The replay reproduces the model issue independently. Full Check #27 acceptance with the live model stack remains blocked.

## Remaining Phase 1 work

Fit and validate a versioned calibration or replacement model on an approved representative corpus spanning prompts, chunks, outputs, and Vault documents. Use an independent holdout to compare benign completion, sensitive-data recall by class, masking precision, whole-span behavior, and multilingual handling. The project readiness report already records weak sensitive-data recall, which makes a blanket relaxation unsafe. Approve and explicitly pin the candidate before repeating Check #27 against disposable PostgreSQL and model services. Verify successful citations, sensitive and hostile controls, source revocation, tenant isolation and fail-closed outage behavior in that run.

This branch changes test and report files only. Data, credentials, deployment volumes, thresholds and approved artifacts were preserved.
