# Phase 3 Security Engine report

**Disposition.** The deterministic masking changes passed scoped application checks. Hostile instruction detection, full grounded acceptance, and production sign-off remain open. PRs #20 and #21 were kept independent. Phase 3 starts from upstream `169d9c97baef8020740fa0d8f82e4cebf60986c5`.

## Original Member 03 tasks

The statuses reconcile the original [roadmap](../security/03-security-roadmap.md), [remaining tasks](../security/MEMBER03_REMAINING_TASKS_REPORT.md), [independent evaluation](../security/INDEPENDENT_SECURITY_EVALUATION.md), [application verification](../security/APPLICATION_SECURITY_TEST_REPORT.md), and [final acceptance](../FINAL_ACCEPTANCE_TEST_REPORT.md) against the code and current checks. “Complete” denotes the original scoped capability. Prior production and staging evidence is identified separately below.

| Task | Status | Evidence or remaining work |
| --- | --- | --- |
| 1 | COMPLETE | Verified upstream SHA and preserved the existing worktrees. |
| 2 | COMPLETE | Ran the deterministic suite and current V4 tests. Older artifact tests are outside this scoped run. |
| 3 | COMPLETE | Shared Contract 1.0 validator passed 14 checks. |
| 4 | COMPLETE | Actual Node-to-Python scanner contract passed in Docker and over authenticated HTTP. |
| 5–8 | COMPLETE | Scanner input validation, oversize fail-closed behavior, timeouts, and executable failure have existing regression and recovery evidence. |
| 9–11 | COMPLETE | Reviewed the subprocess environment allowlist, deterministic entry point, and lack of legacy model invocation on that path. |
| 12–13 | COMPLETE | Compatible Phishing and Behavioral services exist, with pinned five-model staging evidence in final acceptance. No fresh hosted advisory check in this run. |
| 14–15 | COMPLETE | Approved DLP and Document/RAG responded in isolated Docker. DLP outage and recovery were exercised through an authenticated backend. Broader detector quality belongs to tasks 20–31. |
| 16 | COMPLETE | Matched the approved V4 SHA-256 and passed current V4 and external-pin regressions. Private HTTPS V4 inference evidence is from final acceptance. |
| 17 | PARTIAL | Existing direct-override regressions pass. The fresh toy cohort flagged only one of six cases. |
| 18–19 | COMPLETE | Existing Bengali and fullwidth or invisible-format cases passed. Unicode masking now preserves original code-point boundaries on added variants. |
| 20–21 | PARTIAL | Existing spaced, leetspeak, and Base64 instruction regressions pass. The new cohort is too small to establish obfuscation coverage. |
| 22 | COMPLETE | Existing educational controls passed and all 12 fresh benign controls remained unchanged. |
| 23 | COMPLETE | Reviewed the change set. Approved model weights, policy and thresholds are intact. |
| 24 | PARTIAL | Labelled password values now cover width variants. Unlabelled and ambiguous formats remain limited. |
| 25 | PARTIAL | Labelled long and padded tokens and explicit Authorization Bearer fields now mask without a fixed-length tail. Other formats remain limited. |
| 26 | PARTIAL | Supported private-key blocks retain regression coverage. No broader key-format or encrypted-content claims. |
| 27 | PARTIAL | Added width variants of common email syntax and contextual formatted phone numbers. The original 25 North American phone misses remain on the frozen benchmark. |
| 28 | PARTIAL | Existing contextual NID cases pass. Decimal digit folding helps labelled script variants. |
| 29 | PARTIAL | Existing labelled card, IBAN and account coverage passes, including a fullwidth and narrow-space card test. Untagged and ambiguous values remain out of scope. |
| 30 | COMPLETE | Historical development data and the fresh synthetic scorecard are reproducible. |
| 31 | PARTIAL | Re-scored both existing frozen cohorts and added a frozen toy instruction and masking cohort. Small sample sizes, a single fixture author, and observed misses limit claims. |
| 32 | PARTIAL | Backend regressions and nine current live application checks passed. A full supported release acceptance run is outstanding. |
| 33 | PARTIAL | Existing five-service private HTTPS evidence remains applicable to that deployment. Current loopback inference used isolated credentials. Fresh production rotation has no evidence. |
| 34 | PARTIAL | Prior staging Chrome and TLS evidence stands. This run checked Secure, HttpOnly and SameSite cookie headers and Origin rejection over isolated loopback. Target browser and HTTPS acceptance were not repeated. |
| 35 | BLOCKED | Original section 19 checklist was unavailable. |
| 36 | NOT IMPLEMENTED | No qualified reviewer or deployment, retention and restore acceptance evidence is available. |

## Changes and root causes

The sensitive detector previously matched only the original text. Fullwidth field punctuation and contact identifiers could evade matching, grouped phone formats lacked a contextual rule, and long or padded labelled credentials could leave a suffix. The scanner now builds a one-code-point-per-code-point matching view of width variants, decimal digits and selected horizontal spaces. Matches are applied to the original text. Grouped phones require a contact label and a supported format. Explicit Authorization Bearer and supported labelled credentials are masked without decoding arbitrary text. Exact-span and benign controls include an astral Unicode prefix and unchanged punctuation and surrounding prose.

The backend regression explicitly exercises a Document/RAG poisoning signal, an unavailable required model, and source permission revocation before a recovered authorized response. The live PostgreSQL harness adds a real Unicode scanner request, audit redaction, Origin rejection, and secure cookie attribute checks. No mandatory safety threshold or approved model artifact is changed.

## Frozen evaluation and application evidence

Run `python -B docs/security/holdout/phase3_evaluate.py` from the repository root. The 24 Phase 3 synthetic examples were freshly authored separately from the development tests and frozen at SHA-256 `f3cee12fdaf30996daed84b6cbbccb6a79c4cc85a1e28abba6005afdc261e28f` before execution. The runner rejects normalized duplicate text against both historical cohorts and preserves the original recorded reports. This is a single-author, narrow benchmark. It does not establish reviewer independence, semantic non-overlap, or attacker-adaptive coverage.

| Cohort | Main | Phase 3 |
| --- | --- | --- |
| New sensitive-format cases, expected finding and masking change | 0/6 | 6/6 |
| New benign controls preserved | 12/12 | 12/12 |
| New toy instruction cases flagged | 1/6 | 1/6 |
| Original holdout sensitive cases exactly masked | 25/100 | 25/100 |
| Original holdout benign cases with no finding/change | 100/100 | 100/100 |
| Benign companion with no finding/change | 60/60 | 60/60 |

Five new instruction positives returned ALLOW from the deterministic scanner. A sixth returned WARN. The production Document/RAG artifact, tested separately inside a network-disabled container, returned review signals on four of the six toy excerpts for each of document and retrieval stages. The other two excerpts remained below review in each stage. These are classifier observations and policy projections. The actual HTTP Document/RAG BLOCK regression uses an injected contract response and verifies that an untrusted source is withheld before provider egress.

Linux Docker 29.10.1 ran a new disposable PostgreSQL database, a network-disabled backend scanner container, and two separate model containers on loopback. The PostgreSQL harness passed nine grouped live checks, including session and tenant routing, scoped retrieval and history revocation, authorized incident SSE, cooldown and rate limiting, MFA recovery and replay denial, Origin and cookie checks, and scanner/audit redaction. The database stored only synthetic accounts and documents. The harness seeded an authorized clean source only to isolate permission enforcement.

The model probes verified Document/RAG readiness and authenticated inference with version `document-release-v1`, model-key rejection with HTTP 401, and a live DLP sequence through the backend. The approved `dlp-release-v1` returned input risk 67 and HTTP 409 `MODEL_REVIEW_REQUIRED`. Stopping the isolated DLP container returned HTTP 503 `MODEL_INSPECTION_UNAVAILABLE`. The fixed loopback endpoint restored its original 409 after restart. The first attempt used an ephemeral host mapping that changed on restart and was repeated with fixed loopback ports. The test-only model transport was loopback HTTP. It is separate from the earlier private TLS acceptance evidence.

## Exact current outcomes

| Check | PASS | FAIL | BLOCKED |
| --- | ---: | ---: | ---: |
| Backend Node tests | 158 | 0 | 0 |
| Deterministic Python tests | 153 | 0 | 0 |
| Current V4 and artifact pin tests | 3 | 0 | 0 |
| Shared model contract checks | 14 | 0 | 0 |
| Live application HTTP checks against Docker PostgreSQL | 9 | 0 | 0 |
| Docker Node-to-Python scanner contract probe | 1 | 0 | 0 |
| Docker model probes and backend outage/recovery | 5 | 0 | 0 |
| Fresh frozen scanner examples | 19 | 5 | 0 |
| Document/RAG toy probes across document and retrieval stages | 8 | 4 | 0 |
| New full-stack grounded/adversarial provider acceptance, current production HTTPS and rotation, original checklist, formal privacy review | 0 | 0 | 4 |
| **Total** | **370** | **9** | **4** |

The historical 260-case re-score is comparative evidence and is excluded from the totals. The remaining release risks are deterministic instruction misses, Document/RAG misses on toy content, narrow and synthetic masking coverage, and the approved DLP false review that still prevents the grounded acceptance flow. Work on independently authored and reviewed hostile and benign corpora, production transport validation, and a separately approved DLP remediation is required before release.
