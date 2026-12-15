# Test Report — Behavioral Threat Detection AI (Tasks 14–17)

**Executed:** 2026-12-04  
**Test command:** `PYTHONPATH=ai-models/behavioral-threat-detection/src python -m pytest -q ai-models/behavioral-threat-detection/tests`

| Test Suite | Coverage | Result |
|---|---|---|
| `tests/test_data.py` | Synthetic telemetry validation, negative count rejection, deduplication, session-grouped split & 0 overlap | **PASS** |
| `tests/test_features.py` | Deterministic 10-d feature vector, negative/extra field rejection | **PASS** |
| `tests/test_model.py` | Random-init ResMLP training, normal vs brute-force risk score separation | **PASS** |
| `tests/test_api.py` | `GET /health`, `POST /v1/predict` validated via `contracts/check_contracts.py:validate_pair`, 400 rejections, 503 missing artifact | **PASS (2 tests)** |

**Total:** `5 passed, 0 failed` (2.89s in the final rerun).

## Loopback API smoke test

Started with `python ai-models/behavioral-threat-detection/scripts/run_api.py`.

- `GET http://127.0.0.1:8002/health` returned `200` with `ok: true`, `status: ready`, `model_id: behavioral`, `model_version: behavioral-resmlp-1.0.0`, `schema_version: 1.0`.
- A valid `POST /v1/predict` request (`model_id: behavioral`, `stage: behavior`, four non-negative integer counters) returned HTTP 200 with matching `request_id`, `risk_score: 0`, `findings: []`, and `latency_ms: 0.219`.

This is a smoke-test example only, not a general performance claim. The model is trained and evaluated on 100% synthetic telemetry; see `DATASET_CARD.md` and `TRAINING_REPORT.md` for limitations and metrics disclosure.
