# TrustGate AI — Behavioral Threat Detection Model (Member 02, Tasks 14–17)

Custom Residual-MLP neural network for 5-minute account-activity anomaly detection trained from randomly initialized weights on an explicitly labeled synthetic telemetry dataset, serving `POST /v1/predict` and `GET /health` per `docs/shared-api-contract.md` and `contracts/model-*.schema.json`.

## Quickstart (using `uv`)

```powershell
cd ai-models/behavioral-threat-detection
uv sync
uv run python scripts/prepare_data.py
uv run python scripts/train_model.py
uv run python scripts/evaluate_model.py
uv run pytest -q
uv run python scripts/run_api.py
```

## Notes
- Strictly consumes the 4 integer features defined in `contracts/model-request.schema.json`: `requests_5m`, `failed_logins_5m`, `denied_requests_5m`, `documents_accessed_5m`.
- Never accepts `text` and never emits `start`/`end` spans in `findings`.
- Dataset is 100% synthetic (`is_synthetic: true`), split by `session_group_id` with zero overlap.
