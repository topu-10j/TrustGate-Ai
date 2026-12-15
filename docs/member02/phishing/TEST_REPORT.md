# Test Report — Phishing Detection AI (Tasks 10–13)

**Executed:** 2026-12-04  
**Test command:** `PYTHONPATH=ai-models/phishing-detection/src python -m pytest -q ai-models/phishing-detection/tests`

| Test Suite | Coverage | Result |
|---|---|---|
| `tests/test_data.py` | Synthetic dataset schema, malformed rejection, deduplication, domain-disjoint split & 0 overlap | **PASS** |
| `tests/test_features.py` | Deterministic offline URL parsing, code-point `(start, end)` offsets, IP/port/scheme extraction | **PASS** |
| `tests/test_model.py` | Random-init training, artifact serialization, risk score ordering | **PASS** |
| `tests/test_api.py` | `GET /health`, `POST /v1/predict` validated via `contracts/check_contracts.py:validate_pair`, 400 validation errors, 503 missing artifact | **PASS (2 tests)** |

**Total:** `5 passed, 0 failed` (3.05s in the final rerun).

## Loopback API smoke test

Started with `python ai-models/phishing-detection/scripts/run_api.py`.

- `GET http://127.0.0.1:8001/health` returned `200` with `ok: true`, `status: ready`, `model_id: phishing`, `model_version: phishing-mlp-1.0.0`, `schema_version: 1.0`.
- A valid `POST /v1/predict` request (`model_id: phishing`, `stage: input`, text `https://example.com/login`) returned HTTP 200 with matching `request_id`, `risk_score: 0`, `findings: []`, and `latency_ms: 0.433`.

This is a smoke-test example only, not a general performance claim. The model is trained and evaluated on a 100% synthetic offline corpus; see `DATASET_CARD.md` and `TRAINING_REPORT.md` for limitations and metrics disclosure.
