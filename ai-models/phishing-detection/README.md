# TrustGate AI — Phishing Detection Model (Member 02, Tasks 10–13)

Custom neural-network phishing detector trained from randomly initialized weights on an explicitly labeled synthetic offline corpus, serving `POST /v1/predict` and `GET /health` per `docs/shared-api-contract.md` and `contracts/model-*.schema.json`.

## Quickstart (using `uv`)

```powershell
cd ai-models/phishing-detection
uv sync
uv run python scripts/prepare_data.py
uv run python scripts/train_model.py
uv run python scripts/evaluate_model.py
uv run pytest -q
uv run python scripts/run_api.py
```

## Notes
- Dataset is 100% synthetic offline-generated (`is_synthetic: true`), split disjointly by domain group.
- Zero external phishing APIs or pretrained security weights are used.
- `POST /v1/predict` is an internal model service endpoint (not a public browser API).
