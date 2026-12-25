# Application security, RBAC, E2E and DLP verification

## Scope and environment

The reviewed baseline was `1c0957b035b5fb25ff2283fbd89574f04c841f36`, fetched
from `feat/final-integration-2026`. Changes and tests ran in an isolated `/tmp`
checkout on `codex/appsec-rbac-e2e-dlp`. No active demo database or live
container was changed, and no deployment was performed. HTTP tests used local
in-process services, fixture accounts and synthetic document/provider adapters.

## Authentication and RBAC matrix

Expected and actual values below come from the backend HTTP fixture suite
(`login.test.js`, `vault.test.js`, and chat/history tests). They are test
responses, not live-user observations.

| Role / request | Expected HTTP/result | Actual fixture result | Evidence |
| --- | --- | --- | --- |
| Admin login with stored password | 200; returned role is `admin` | 200; exact stored identity/role returned | `login.test.js` |
| Employee login with stored password | 200; returned role is `employee` | 200; exact stored identity/role returned | `login.test.js` |
| Intern login with stored password | 200; returned role is `intern` | 200; exact stored identity/role returned | `login.test.js` |
| Any role, missing/invalid credentials | 401 | 401; unknown and incorrect credentials have the same body | `login.test.js` |
| Any role, caller supplies a different `role` at login | 400 | 400; role is not accepted from the request | `login.test.js` |
| Unauthenticated `/api/auth/me`, chat, audit, document management | 401 | 401 | login/Vault tests |
| Admin confidential-budget chat and audit | 200 | 200 | `login.test.js` |
| Employee or Intern confidential-budget chat and audit | 403 | 403 | `login.test.js` |
| Employee or Intern document upload/manage/archive | 403 | 403; fixture store write count remains zero | `vault.test.js` |
| Employee or Intern role-filtered document list | 200; only adapter-authorized rows | 200; returned row is role-filtered | `vault.test.js` |
| Admin document upload | 201; pending scan metadata, no document body in response | 201; verified | `vault.test.js` |

Session checks also returned 401 for the prior cookie after account switching,
401 for bearer use of the cookie token, and 401 after the 30-minute expiry.
Logout returned 204 and revoked the cookie. Untrusted login/logout origins
returned 403; the bounded login route returned 429 after its configured attempt
limit.

## API security and tenant evidence

| Check | Expected | Actual fixture evidence |
| --- | --- | --- |
| History without session | 401 | 401 for list and delete |
| Caller-supplied owner/email in history query | 400 | 400; owner is derived from authenticated session |
| Admin reads/deletes another account's history by ID | no cross-account data; 404 for delete | empty list and 404; owner's delete succeeds with 204 |
| History pagination/mode | own account and requested mode only | keyset cursor retains timestamp precision and queries bind owner/mode |
| Changed role or source permission at history read | deny stale access | current role and each source permission are rechecked |
| Organization/tenant boundary | tenant-bound query/schema selection | parameterized, validated org schema and owner-bound SQL covered in backend tests |
| Arbitrary document ID / unauthorized source | no restricted body/citation | admin-only document management returns 403 to Employee/Intern; enterprise tests withhold warning-bearing source and persist only allowed IDs |
| Invalid token and revoked/expired session | 401 | 401 for invalid bearer, replaced cookie, expired cookie and logged-out cookie |
| Cross-origin state change | 403 | 403 with `ORIGIN_NOT_ALLOWED`; no session cookie issued |

These are controlled HTTP and store-adapter tests. A fresh two-tenant PostgreSQL
runtime exercise was not run in this task, so live database tenant isolation
remains unverified here. No live tenant data was read.

## Secure Chat and document E2E

The repository browser harness ran with local Chromium against an in-process
synthetic backend and provider. It reported:

1. Unauthenticated redirect and MFA-required login: **PASS**.
2. Employee General Chat keyboard interaction, progress and answer rendering,
   stateless provider payload, and mobile width: **PASS**.
3. Sanitized provider failure and retry: **PASS**.
4. General/Enterprise transcript separation and logout preventing another
   provider call: **PASS**.

The harness had two stale DOM selectors; those were corrected and the complete
four-flow run then passed. The backend tests additionally cover Intern
enterprise access denial for confidential catalog content (403), prompt
injection block before retrieval/provider use, source withholding, masked
output, output security metadata and refusal to persist flagged turns. An
Admin upload returns scan metadata only; Employee and Intern cannot invoke the
admin upload/manage endpoints. This browser run did not exercise a live
PostgreSQL document worker, a real AI provider, or cross-tenant citations.

## DLP quality evaluation

The earlier evaluation supplied for this task recorded SAFE specificity
71.7%, FINANCIAL recall 62.5%, PII recall 66.7%, and aggregate exact spans
324/401 (80.8%). The repository's checked-in release audit separately records
363/401 exact API spans on its 600-row test set; those span totals come from
different evaluation contexts and are not interchangeable. The classifier
artifact, classifier thresholds and orchestrator policy were not retrained or
changed, so the earlier model-classification rates are not claimed as
improved. The fresh metrics below measure deterministic exact-span behavior.

Two earlier corpora (`development_holdout.jsonl` and
`development_holdout_v2.jsonl`) were used to refine the rules; neither is
claimed as blind acceptance data. After the detector changes were frozen, a
separate 50-row corpus was prepared with 28 sensitive positives, 22 benign
controls and unique source groups. Its SHA-256 is
`be189882581eebc8598e01ea5f34c7e93ea7394253619df0aee996837540f3a3`. The
single author did not inspect model output before freezing/scoring the final
corpus. It has no external annotator or customer lineage; this remains a small
synthetic blind engineering evaluation, not production acceptance.

| Final blind holdout metric | Before | After |
| --- | ---: | ---: |
| Exact sensitive spans | 18/28 (64.3%) | 27/28 (96.4%) |
| FINANCIAL exact recall | 4/12 (33.3%) | 11/12 (91.7%) |
| PII exact recall | 10/12 (83.3%) | 12/12 (100%) |
| CREDENTIAL exact recall | 4/4 (100%) | 4/4 (100%) |
| SAFE specificity | 17/22 (77.3%) | 20/22 (90.9%) |
| Exact span precision, including false positives on SAFE rows | 18/24 (75%) | 27/30 (90%) |
| Benign false positives | 5 | 2 |

The final holdout records two residual benign findings (password guidance with
terminal punctuation and a Luhn-valid build identifier) and one financial
number localized as a card rather than an account. These were not tuned away
after scoring. Detector changes add checksum-validated IBAN spans,
explicit-context bank account spans, narrowly adjacent trailing NID labels,
and suppress Bangladesh phone-shaped values adjacent to project/reference ID
fields. Invalid IBANs and unlabelled account-like numbers stay clear. Unicode
code point offsets are retained. No acceptance threshold or classifier
artifact changed. Malformed non-text input and excessive spans remain
fail-closed.

## Regression and contract results

| Suite | Result |
| --- | ---: |
| Backend Node tests | 177/177 pass |
| Frontend Node tests | 74/74 pass |
| Frontend production build | pass |
| Browser E2E synthetic flows | 4/4 pass |
| Security Engine pytest suite | 200 pass; 2 warnings |
| Focused DLP HTTP/span tests | 17/17 pass |
| Shared API contract checks | 14/14 pass |

The security-engine warnings were Starlette's `python_multipart` pending
deprecation and a deliberately duplicated DOCX ZIP member fixture. No CI result
or test count is presented as proof that every live user flow was exercised.

## Integration coordination

PR #25 remains open and draft, with head `1c0957b...` and base `main`; reviewers
are requested. Repository metadata does not identify which person is
“Teammate A” or link that label to a separate PR. No merge or deployment was
performed. A distinct review PR for this work is intended to target
`feat/final-integration-2026`.

## Remaining blockers

- A live isolated two-tenant PostgreSQL run and live citation authorization
  check were not performed.
- Admin, Employee and Intern browser login journeys were not all exercised in
  Chrome; role boundaries were covered by controlled backend HTTP tests.
- External provider, real Vault worker, SIEM and production TLS/secret flows
  remain outside this local verification.
- The original DLP classifier SAFE/FINANCIAL/PII metrics remain unchanged and
  below any stronger operational claim. The new exact-span check is small and
  synthetic; reviewed representative holdout data is still needed.
- “Teammate A” cannot be mapped to a PR from the available GitHub metadata.
