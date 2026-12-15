# Implementation Plan — Behavioral Threat Detection AI (Tasks 14–17)

## Architecture Choice (Task 15)
- **Model:** Custom Residual MLP Binary Classifier (`Input 10 → Dense 32 ReLU + Residual Skip → Dense 16 ReLU → Output 1 Sigmoid`) implemented from scratch in **NumPy** (`behavioral_detection.models.architecture`), trained from **He random initialization** with class-weighted binary cross-entropy and Adam optimizer.
- **Output Semantics:**
  - `raw_probability`: Sigmoid output `p ∈ (0, 1)` (assessed for calibration on held-out test set via ECE/Brier score).
  - `confidence`: Threshold-calibrated confidence (`p` when `risk_score >= threshold_score`, else `1 - p` or omitted when no finding emitted).
  - `risk_score`: Integer `round(100 * p)` clamped to `0..100`, aligned with `docs/shared-api-contract.md` §15 bands (`0-24 LOW`, `25-49 MEDIUM`, `50-74 HIGH`, `75-100 CRITICAL`).
  - Finding `BEHAVIORAL_ANOMALY` is emitted whenever `p >= tuned_threshold` (never includes `start`/`end` spans).

## Pipeline Steps
1. **Task 14 (`prepare_data.py`):** Generate synthetic session-grouped activity windows → validate ranges/nulls → deduplicate → group-aware split (`train`/`val`/`test`) → save processed JSONL & split manifest.
2. **Task 15 & 16 (`train_model.py`, `evaluate_model.py`):** Fit train-only scaler → train Residual MLP from random initialization → sweep thresholds on `val` for optimal F1 with bounded FPR → evaluate on held-out `test` (Precision, Recall, F1, FPR, FNR, Confusion Matrix, ROC-AUC, PR-AUC, calibration Brier/ECE, p50/p95 latency) → save artifacts & reports.
3. **Task 17 (`run_api.py`, `api/app.py`):** FastAPI service implementing `GET /health` and `POST /v1/predict` validated against `contracts/model-*.schema.json`.
