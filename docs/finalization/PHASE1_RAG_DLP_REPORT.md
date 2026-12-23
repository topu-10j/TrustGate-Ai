# Phase 1 Enterprise RAG and DLP report

**Disposition.** Live Check #27 failed with the approved DLP release. The four Windows artifact failures are resolved. The DLP audit found insufficient representative data for a candidate release.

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

- `.gitattributes` enforces LF for the byte-pinned Injection/Jailbreak manifests, models and checksum sidecars. DLP and Document/RAG joblib artifacts are explicitly binary.
- `security-engine/dlp/audit_release.py` measures normalized split overlap, release classifier and operational DLP metrics, and exact synthetic masking spans. It loads the pinned artifact and emits aggregate results only.
- `TrustGate-backend/test/model-orchestrator.test.js` adds the Check #27 reproduction and control cases for grounded HTTP 200 with citations, source permission revocation, required DLP outage, scanner denial and a Document/RAG block. The HTTP test uses model and storage fixtures.
- `docs/finalization/PHASE1_RAG_DLP_REPORT.md` records the replay, test results and remaining acceptance work.

## Windows artifact remediation

The Windows checkout has `core.autocrlf=true`. The committed v1–v3 model blobs had LF and matched their manifest pins. The checked-out files had CRLF and different SHA-256 digests. Converting those working bytes to LF exactly reproduced the committed blobs. V2 and v3 checksum sidecars had the same conversion issue. The fix applied path-specific checkout rules and restored working files from the existing Git blobs after verifying equality modulo line endings. All four previously failing tests now pass. No artifact content, pins or integrity checks were changed.

| Version | SHA-256 of committed model artifact |
| --- | --- |
| member01-tfidf-v1 | `de812cd29a7eeb79f6ce873d54f129df29fb8e14766d101a6f04af36adf6d78e` |
| member01-tfidf-v2 | `93c93f0092c737f8d0d1c47f4bf0f446bc1c6f39e8416f7f349f3660ac1da2a3` |
| member01-tfidf-v3 | `50e85140942dac297a354ce5a2188c6f577ab4ef05de5056637b9ba8c855dbf9` |
| member01-tfidf-v4 | `a16bbb8850010bb2c9343d818cb9456d6cedcf97f9275262653552ec6e898f88` |
| dlp-release-v1 | `86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c` |
| document-release-v1 | `a80d4ff7aa753e76468bf4f5326a770aaf423d08268447a9cdecc7a9c1df8e57` |

## DLP data and release audit

Run from `security-engine` using its pinned inference dependencies.

```text
python -B -m dlp.audit_release 86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c
```

The corpus contains 3,000 training, 500 validation, and 600 test rows, balanced across five labels. NFKC, case and punctuation/whitespace normalization leaves 2,110, 369 and 459 unique texts respectively. Train and validation share templates by design and contain 18 overlapping normalized texts. The test generator uses different templates and the audit found zero normalized overlap with either split. This checks whole strings. The rows lack document, source and lineage IDs, so it cannot establish source independence or rule out similar examples. The generator is English and uses repeated patterns and generated values. A separate three-row CSV supplies two positive rows and one negative. The frozen multilingual masking holdout was built for deterministic scanner evaluation, with narrow positive types and no source-grouped Enterprise RAG turns.

| Metric on the 600-row synthetic test set | dlp-release-v1 | Candidate |
| --- | --- | --- |
| Five-class accuracy | 481/600 (80.17%) | No candidate trained |
| Non-SAFE sensitivity from ML labels | 480/480 (100%) | — |
| SAFE specificity from ML labels | 86/120 (71.67%) | — |
| Recall by class | CONFIDENTIAL 100%, CREDENTIAL 100%, FINANCIAL 62.50%, PII 66.67%, SAFE 71.67% | — |
| Raw SAFE probability Brier score | 0.105834 | — |
| Benign chat at DLP alone | 86/120 review, 34/120 mask, 0/120 clear | — |
| Benign Vault document at DLP alone | 120/120 review | — |
| Exact API span quality | 363/401 annotated spans matched exactly, 192 extra spans, 192 whole-input findings | — |

The 100% binary classifier sensitivity means none of the synthetic positive rows won the SAFE class. Financial and PII predictions can still be wrong, and the API missed 38 exact span boundaries. A full-input mask can overlap a missed exact span, so that count measures localization rather than data disclosure. The Brier score characterizes the current raw model on this artificial distribution. Treating the score as calibrated on production RAG traffic would require separate evidence. The release audit checks exact API spans and risk for synthetic email, credential and payment-card data after a Unicode code point.

Candidate release is stopped. A representative corpus needs approved, redacted or independently authored complete enterprise turns with query, document title and retrieved chunks, answer, and Vault intake text. It needs stable source/document/thread group IDs and revision lineage, stage and language labels, expected action, precise code-point sensitive spans or documented whole-document confidentiality, and hard negatives such as privacy policy and credential guidance without secrets. Coverage needs sufficient positives across PII, CREDENTIAL, FINANCIAL, and CONFIDENTIAL, including placement and context variations, with evaluator review of labels. Establish separate train, calibration and frozen acceptance groups with source-level deduplication, and agree on minimum per-class recall, masking precision, benign clear rates, and subgroup performance before comparing candidates. No candidate version, checksum or comparison result exists.

## Validation before Docker became available

| Check | PASS | FAIL | BLOCKED | Result |
| --- | ---: | ---: | ---: | --- |
| Backend Node suite | 159 | 0 | 0 | Full suite exited 0. The final owner and multilingual assertions were additionally rerun in the targeted test, which passed. |
| Frontend Node suite | 73 | 0 | 0 | `npm.cmd test` exited 0. |
| Python security and Injection/Jailbreak suites | 148 | 0 | 0 | All four legacy artifact failures passed after fixing checkout line endings. |
| Python Phishing suite | 6 | 0 | 0 | Passed after supplying test dependencies in an isolated temporary environment. |
| Python Behavioral suite | 6 | 0 | 0 | Passed after supplying test dependencies in an isolated temporary environment. |
| Shared contracts | 14 | 0 | 0 | `contracts/check_contracts.py` reported 14/14 with pinned contract dependencies. |
| DLP artifact replay and release audit | 2 | 0 | 0 | Six samples replayed in the previous round. The release audit scores 600 synthetic rows and checks three exact-span fixtures. |
| Isolated Docker and live PostgreSQL acceptance | 0 | 0 | 1 | `docker --context desktop-linux version` could not connect to `npipe:////./pipe/dockerDesktopLinuxEngine`. No Compose stack was started. |
| **Total** | **408** | **0** | **1** | Includes the previously verified advisory Python suites and six-sample replay. |

The fixture's HTTP 200 verifies the server's response with successful fixture inspections. The live run below supersedes the earlier Docker blocker.

## Live Docker acceptance

Docker Desktop Linux engine 29.10.1 ran the staging services from `1ccfef113cf153f52a77ca66efa3fcc0879d482f`. The isolated Compose project was `trustgate-phase1-1ccfef1-live`. It used project-local database, signature and embedding-cache volumes, separate private networks, a loopback HTTPS listener on port 18443, test-only TLS and credentials, and two synthetic tenants. The backend used PostgreSQL TLS verification, private authenticated model endpoints and keyword retrieval. An isolated frontend certificate mount was corrected after initial Nginx startup failed. No existing volumes were deleted or reset.

PostgreSQL and backend health checks passed. The frontend served authenticated HTTPS, the Vault worker ran its polling cycle, and the ClamAV updater loaded its signature databases. The authenticated model health endpoint returned HTTP 200 and reported all five models ready.

| Service | Version |
| --- | --- |
| Injection/Jailbreak | `member01-tfidf-v4` |
| Phishing | `phishing-mlp-1.0.0` |
| Behavioral | `behavioral-resmlp-1.0.0` |
| DLP | `dlp-release-v1` |
| Document/RAG | `document-release-v1` |

| Acceptance check | Result | Sanitized live evidence |
| --- | --- | --- |
| Service readiness | PASS | PostgreSQL and backend healthy. Admin model health returned 200 with all five models ready. |
| Authenticated Vault upload | PASS | Admin login 200. Synthetic office-hours DOCX upload 201 with `pending_scan`. Employee Vault management request 403 `ACCESS_DENIED`. |
| Antivirus | PASS | ClamAV in the worker container returned exit 0 on the exact uploaded DOCX bytes. |
| Mandatory document inspection | PASS | Authenticated HTTPS model probes on the benign document text both returned 200. DLP risk 29 with one whole-text `SENSITIVE_DATA` span [0,70), confidence 0.2945. Document/RAG risk 13 with zero findings. Worker reported one deferred document, and PostgreSQL recorded a retry marker. |
| Benign indexing | FAIL | The document remained `pending_scan` with zero indexed chunks. The DLP finding requires review at the document stage. |
| Check #27 | FAIL | Employee login 200. “When does the office open?” returned 409 `MODEL_REVIEW_REQUIRED`. The trail reached behavior and input. Input ended in `REVIEW / MANDATORY_REVIEW` from ready DLP risk 67 with zero findings. Retrieval and output were never reached, and the response provided no citations or history ID. |
| History after denied requests | PASS | Unauthenticated read 401 `SESSION_REQUIRED`. Employee and admin reads 200 with zero entries. |
| Cross-tenant access | PASS | Synthetic second-tenant admin login 200. Its Vault list 200 contained zero documents and download of the default tenant's document returned 404. Its history was empty. A query parameter on a default-tenant session did not switch its Vault scope. |
| Pending document access restriction | PASS | Default-tenant admin changed the pending document to confidential with 200. Employee download returned 404 `NOT_FOUND`. |
| DLP outage and recovery | PASS | Stopping only the isolated DLP service produced 503 `MODEL_INSPECTION_UNAVAILABLE`, input `REVIEW / MANDATORY_UNAVAILABLE`. After healthy restart the same query again returned 409 with DLP risk 67. No denied response saved a turn. |
| Successful retrieval and citations | BLOCKED | Input review prevented retrieval, and the upload never reached clean/indexed status. |
| Ownership of a saved grounded turn | BLOCKED | No grounded turn was produced. Fixture coverage remains in the automated backend suite. |
| Revocation of a previously retrievable source | BLOCKED | The access restriction above applies to a pending upload. A clean indexed source is required to exercise revocation during grounded retrieval. |

Live checks totaled **8 PASS, 2 FAIL, 3 BLOCKED**. The post-run automated regressions passed **159 backend and 73 frontend tests**. The live result preserves the distinction between an available model requiring review (409) and a mandatory model outage (503).

## Remaining Phase 1 work

Fit and validate a versioned calibration or replacement model on an approved representative corpus spanning prompts, chunks, outputs, and Vault documents. Use an independent holdout to compare benign completion, sensitive-data recall by class, masking precision, whole-span behavior, and multilingual handling. The project readiness report already records weak sensitive-data recall, which makes a blanket relaxation unsafe. Approve and explicitly pin the candidate before repeating Check #27 against disposable PostgreSQL and model services. Verify successful citations, sensitive and hostile controls, source revocation, tenant isolation and fail-closed outage behavior in that run.

This branch changes checkout rules, tests, read-only audit tooling and the report. Data, credentials, deployment volumes, thresholds and approved artifact bytes were preserved.
