# Final Security Test Report

## Unit tests

| Run | Result | Scope |
|---|---|---|
| Phase 0 baseline, full Python suite | 150 collected; 143 passed; 7 failed | Failures were all in untouched `member01_model/test_inference.py`; the model loader reported the trained artifact unavailable. |
| Final full Python suite | 170 collected; 163 passed; 7 failed | All failures remain in untouched `member01_model/test_inference.py`. Five report `ModelUnavailable`; two HTTP assertions receive 503 instead of 200 because the trained model cannot load. |
| Targeted changed-engine regression run | 161 passed | `tests/test_security.py`, `tests/test_model_api.py`, and `tests/test_dlp_dataset.py`; run after the detector/masking changes and before the final full-suite run. |
| Python compile check | Passed | `security`, `tests`, and `evaluation`. |
| Labeled deterministic evaluation | 46 examples; 32 TP, 14 TN, 0 FP, 0 FN | Development-only corpus; see the non-independent evaluation caveat in `04-evaluation-report.md`. |

The final full-suite run was performed once after the changes. The unchanged
Member 01 artifact-dependent failures are not evidence of a passing model
acceptance suite.

## Mock-based integration

The changed legacy model adapter tests use controlled response fixtures.
`tests/test_model_api.py`: 24 passed after making legacy invocation explicitly
opt-in. These results do not prove a live service or endpoint works.

## Local live verification

Actual local scanner subprocess checks returned:

- benign synthetic prompt: `ALLOW/LOW`
- prompt above the Python scanner maximum: `BLOCK/CRITICAL`
- empty prompt: rejected
- 1 ms subprocess timeout: rejected
- nonexistent Python executable: rejected

No model-provider or third-party calls were made.

## Staging / production

**NOT TESTED.** No staging host, private model network, production credential,
or deployment environment was used. The Member 01 report's earlier acceptance
results are referenced in this repository but were not rerun here.

## BLOCKED / external dependencies

- The Python test environment cannot load Member 01's trained model artifact;
  seven baseline inference tests fail for this reason.
- Phishing and Behavioral model owner/version/artifact/endpoint details remain
  unconfirmed.
- Mandatory DLP and Document/RAG Contract 1.0 endpoints/private networking are
  unavailable for this local run.
- Full Member 01 requirements text and section 19 demo checklist were not
  supplied.
