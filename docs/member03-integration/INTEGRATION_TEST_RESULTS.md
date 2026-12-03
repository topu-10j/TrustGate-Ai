# Integration Test Results

## Baseline before integration changes

| Suite | Result |
|---|---:|
| Python Security Engine | 149 passed |
| Backend | 74 passed |

## Focused integration validation

| Command/scope | Result |
|---|---:|
| `python -m pytest -q tests\test_model_api.py` | 23 passed |
| `node --test test\integrated-backend.test.js` | 18 passed |

The Python tests cover authenticated orchestrator and individual endpoint
requests, health response validation, actual DLP response normalization,
orchestrator HTTP 500 fallback, partial endpoint failure, API-key failure,
timeouts, connection failures, invalid JSON/schema/scores/spans, input bounds,
sanitized errors/logs, score combination, malicious-result precedence, and
DLP-span masking.

The backend integration test runs the real scanner subprocess against a local
mock Model API, verifies the API key remains server-side, confirms DLP metadata
and masked output reach `/api/security/scan`, and confirms a malicious Model
API result blocks grounded chat before answer generation. A separate test
verifies review-required results stop integrated chat before retrieval.

## Live verification

`GET http://localhost:8000/health/ready` was attempted and unavailable. Live
service behavior, real DLP model outputs, authentication against Member 04's
running service, and Docker networking are therefore **not verified**. No live
API success is claimed. The inspected branch's contract discrepancies and
readiness/key configuration limitations are recorded in
[MEMBER04_MODEL_API_INTEGRATION.md](./MEMBER04_MODEL_API_INTEGRATION.md).

## Final full-suite validation

| Suite | Result |
|---|---:|
| Python Security Engine | 172 passed |
| Backend | 77 passed |
| Frontend tests/build | Not run; no frontend files were changed. |

`git diff --check` passed during final review. The live Model API remains
unavailable, so final test results are from local code and mocked API responses
only.
