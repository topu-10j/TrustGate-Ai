# Member 03 security recovery report

The checkpoint on `feat/member03-security-recovery` is based directly on the approved Member 01 and Member 04 integration commit `805b7b29b2ea7581bbc2cd30442acec79bb3966f`. The recovered scanner rules, tests, fixtures, evaluation tools, and playbook are the work of Member 03 (Yasin), recovered from `origin/security/member3-final` at `0aabf600fbbbcb9bb21c466dc0d41973a435414e`. Member 01 performed the selective integration and checkpoint review. [36-task roadmap](./03-security-roadmap.md)

## Recovered implementation

- Added deterministic injection, jailbreak and suspicious-instruction rules, including Bengali rules. Detection checks the original text alongside Unicode NFKC, format-character removal, selected whitespace and leetspeak matches, and bounded UTF-8 Base64 decoding. Sensitive-data spans still refer to the original text.
- Recovered masking for selected labelled passphrases, prefixed credentials, Bangladesh national IDs, and labelled cards, IBANs and account numbers. Existing password, email, Bangladesh phone and private-key handling remains covered by the regression suite.
- Recovered scanner and dataset tests, a 46-case synthetic scanner corpus and evaluator, a three-row DLP tooling fixture, and the proposed incident-response playbook. The DLP fixture audit found one negative and two positive examples and correctly reported it lacks enough data for a stratified split. It is independent of the deployed Member 04 DLP artifacts.

## Integrated and excluded files

| Disposition | Files |
|---|---|
| Updated | `security-engine/README.md`, `security-engine/security/{injection_detector,jailbreak_detector,security_engine,sensitive_data}.py`, `security-engine/tests/test_security.py` |
| Added | `security-engine/security/text_normalization.py`, `security-engine/tests/test_dlp_dataset.py`, `security-engine/dlp_dataset.py`, `security-engine/datasets/dlp_dataset.csv`, `security-engine/evaluation/{corpus.jsonl,run_evaluation.py}` |
| Documentation | `docs/security/07-incident-response-playbook.md` recovered from Member 03. `docs/security/03-security-roadmap.md` and this report update the integration status, evidence and blockers. |
| Excluded | `security-engine/security/model_api.py`, `security-engine/tests/test_model_api.py`, legacy additions to `analyze_prompt()`, and the legacy model configuration and compatibility instructions in the original README. |
| Superseded | Historical `docs/security/{00-baseline,01-integration-status,02-security-assessment-and-threat-model,04-evaluation-report,05-final-security-test-report,06-findings-and-blockers,08-privacy-and-compliance,09-demo-checklist,10-blockers-and-external-dependencies,MEMBER_COORDINATION_REQUESTS}.md` remain available at the approved Member 03 ref. Current findings and evidence are recorded here and in the roadmap. |
| Inventory only | Member 02 model trees, frontend and Git history. |

The primary integration conflict was Member 03's pre-contract text-only model adapter versus the Node.js Combined AI Orchestrator. The recovery copied only deterministic changes into the scanner core and retained the existing function signature and CLI payload. It also preserves baseline pattern matches by scanning the original input, limits new Bengali educational cues to the new Bengali rules, and preserves complete masking placeholders while continuing to mask adjacent value suffixes. The backend, contracts, frontend, model artifacts, Docker and private HTTPS configuration, PostgreSQL controls, and scoring thresholds have zero patch changes. [Baseline staging evidence](../MEMBER01_MEMBER04_INTEGRATION_REPORT.md)

## Focused verification

| Check | Result |
|---|---|
| Python 3.13.14 focused suite | **148 passed**, comprising 139 scanner and dataset regressions and nine Member 01 inference tests covering V1 through V4. |
| Deterministic development corpus | **46 cases**, 32 true positives, 14 true negatives, zero false positives or negatives. This corpus informed rule tuning and provides development-set evidence only. An independent benchmark is pending. |
| Shared Contract 1.0 checks | **14 passed**. |
| Node backend | **28 passed** across scanner validation and queue, backend review fixes, integrated backend and model orchestrator tests. |
| Actual Node-to-Python scanner | **6 passed** for benign input, fullwidth injection with email masking, oversize response, empty-input rejection, timeout and missing executable. |
| Pinned V4 local HTTP | **Passed** with HTTP 200, a valid Contract 1.0 body and version `member01-tfidf-v4`. |
| Existing Member 02 weights | **15 passed** in isolated FastAPI checks. Both services reported ready with matching digests, validated every supported prediction stage, rejected missing auth and invalid stages, and returned HTTP 503 for readiness and inference with a wrong digest. |
| Existing staging evidence | The approved baseline recorded **12 passed** live checks. Recovery reused that evidence without rerunning Docker or staging. |

### Seven historical inference failures

The approved V4 pin in the baseline deployment configuration is `a16bbb8850010bb2c9343d818cb9456d6cedcf97f9275262653552ec6e898f88`. It matched the exact bytes of the checked-out V4 JSON and its checksum file. The nine inference tests passed with ordinary checkout bytes. The HTTP probe loaded V4 with the release pin enforced.

Member 03 reported seven failures in the inference test file, which exercises four artifact versions. The Member 03 tip lacks the baseline's V4 LF checkout rules. Converting the model JSON and checksum files to CRLF in disposable copies reproduced the reported pattern of five `ModelUnavailable` errors and two assertions receiving HTTP 503. The original failing checkout was unavailable and its bytes were not inspected. The reproduction demonstrates that CRLF conversion can explain the failures. The baseline LF attributes cover V4. The legacy V1–V3 checks still depend on retaining the original byte representation. [Member 01 integration evidence](../MEMBER01_MEMBER04_INTEGRATION_REPORT.md)

## Member 02 model inventory

Source is `origin/feat/member02-final-completion` at `b5ba5a61dd92fa1f7bbd9550e1f0c73713d5120a`. Each model directory contains model, feature extraction and inference source, checked-in NumPy weights, model metadata, raw and cleaned data, processed train/validation/test data, sample data, training history, split manifests, evaluation metrics, an API entry point, API tests, and a Dockerfile.

Both `pyproject.toml` files declare Python `>=3.11` and runtime dependencies `fastapi>=0.115.0`, `httpx>=0.27.0`, `jsonschema>=4.23.0`, `numpy>=2.0.0`, `pydantic>=2.7.0`, `pyyaml>=6.0.1`, and `uvicorn>=0.30.0`. Both declare `pytest>=8.0.0` for development and `setuptools>=68.0` for builds. Dependency locks are at `ai-models/phishing-detection/uv.lock` and `ai-models/behavioral-threat-detection/uv.lock` in the same source commit.

| Model | Checked-in artifact | Reported evaluation on synthetic data | Contract 1.0 |
|---|---|---|---|
| Phishing | `ai-models/phishing-detection/artifacts/phishing_model.npz`, 33,356 bytes, version `phishing-mlp-1.0.0`. Observed SHA-256 `746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea` | 1,680 train, 360 validation, 360 test. Reported F1 1.0000 with domain-disjoint splits. | Text at `input`, `retrieval`, `output` and `document`. Finding type `PHISHING`. |
| Behavioral | `ai-models/behavioral-threat-detection/artifacts/behavioral_model.npz`, 6,496 bytes, version `behavioral-resmlp-1.0.0`. Observed SHA-256 `7b486d444124676d0d78a6e48c5f78122e6a94fb0f36a5af2d226d671c9c145a` | 2,008 train, 433 validation, 425 test. Reported F1 0.9956 with session-disjoint splits. | `behavior` with `requests_5m`, `failed_logins_5m`, `denied_requests_5m` and `documents_accessed_5m`. Finding type `BEHAVIORAL_ANOMALY` without text spans. |

Companion metadata is at `ai-models/phishing-detection/artifacts/model_meta.json` with observed SHA-256 `b00ba45d51767c4f18b4fdbf1c09600bc6f650d59d504705954aaa462446e97c` and `ai-models/behavioral-threat-detection/artifacts/model_meta.json` with observed SHA-256 `aa28a790fa86094eee90c0bb060c7df837eebdf2a3467715cc0cb96f984e4101`.

Both expose `GET /health`, `GET /health/ready` and `POST /v1/predict`. Their prediction envelopes and model-specific findings match the current schema and Node stage definitions. The observed digests identify the files in the approved Member 02 ref. Release pin approval and live integration remain open. The source supports optional API keys and checksum pins, so the deployment must enforce both before exposure. The shipped metrics are synthetic holdout results and were inventoried without rerunning benchmarks.

The isolated Member 02 test suites reported six passes each against the baseline contracts. After execution, inspection showed some upstream tests fit new toy models in temporary directories. Those tests do not establish compatibility of the shipped weights. No shipped artifact was written or retrained. The existing-weight API checks were run separately through the FastAPI client with the actual checked-in weights and observed digests.

## Remaining work and blockers

1. Member 01 and the deployment owner should approve the two Member 02 models for release and assign ongoing service ownership. Pin the artifacts and metadata, require readable secret files and digest configuration at startup, and validate the packages under their release lockfiles. Configure the Node adapters with private HTTPS URLs, expected versions, CA and address pins, and distinct secret references. Verify auth, health, timeouts, wrong-version rejection, and the Behavioral feature source in the intended deployment.
2. Rehearse service-key rotation and verify production HTTPS and authenticated browser flows once an approved deployment is available. Member 04 already supplied DLP and Document/RAG services. The previous blockers for their Contract 1.0 availability, staging private HTTPS, per-service authentication, V4 readiness, PostgreSQL TLS and staging browser connectivity are resolved by the baseline evidence.
3. Freeze an independently authored scanner holdout and evaluate precision and recall, including benign multilingual traffic and selected masking formats. Run the complete backend acceptance suite for release. Obtain the missing section 19 checklist and complete the formal privacy/compliance review.

Confirmed release blockers are the absence of approved, deployed endpoints for Phishing and Behavioral and the unavailable original section 19 checklist. Production HTTPS, credential rotation and a formal review remain open verification requirements.

### Additional items from the Member 03 handover

The checkpoint request identifies Threat Intelligence and SIEM as pending handover items. The separate final handover text was unavailable in the approved source tree. Status below comes from inspection of the approved baseline and Member 03 source.

| Item | Status | Existing implementation and next step |
|---|---|---|
| Threat Intelligence | Not implemented | Local deterministic detections and model inspection exist. The reviewed source contains no threat-feed ingestion, indicator store, or feed-driven enrichment. Before implementation, confirm the feed owner, approved providers, indicator lifecycle, and permitted use. |
| SIEM integration | Partial | The Node backend persists audit events and provides an authenticated Admin incident API and event stream. The reviewed source contains no external SIEM connector, event mapping, or delivery validation. Confirm the collection target, allowed fields, tenant boundaries, and delivery requirements before implementing export. |

## Git diff scope

The recovery diff covers 15 files. Six tracked scanner, test, and README files are modified. Nine recovery files are new, including three security documents, two deterministic tools, two data fixtures, the normalization module, and dataset tests. The existing untracked `TrustGate-member01-9715473/` directory is outside the checkpoint. The checkpoint has the approved integration commit as its sole parent and leaves the source branches intact.
