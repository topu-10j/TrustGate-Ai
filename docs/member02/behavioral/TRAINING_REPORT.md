# Training & Evaluation Report — Behavioral Threat Detection (`behavioral-resmlp-1.0.0`)

## 1. Dataset Split Summary (Session-Group Disjoint)
- **Train:** `2,008` windows (`1,455` normal, `553` anomalous, `27.54%` positive, `504` session groups)
- **Validation:** `433` windows (`316` normal, `117` anomalous, `27.02%` positive, `109` session groups)
- **Held-Out Test:** `425` windows (`313` normal, `112` anomalous, `26.35%` positive, `107` session groups)
- **Session Group Overlap Across Splits:** `0` (`leakage_check.passed = true`)

## 2. Held-Out Test Metrics (Tuned Validation Threshold = `0.50`)

| Metric | Observed Test Result |
|---|---|
| Precision | `0.9912` |
| Recall | `1.0000` |
| F1 | `0.9956` |
| FPR / FNR | `0.0032` / `0.0000` |
| Accuracy | `0.9976` |
| Confusion Matrix | `TP=112, FP=1, TN=312, FN=0` |
| ROC-AUC / PR-AUC | `1.0000` / `1.0000` |
| Brier Score / ECE | `0.0017` / `0.0042` |
| Latency (mean / p50 / p95) | `0.0809 ms` / `0.0747 ms` / `0.1253 ms` |

- **Error Analysis:** 1 borderline false positive observed (`scenario: rampup_burst_abuse`, `requests_5m=16, failed_logins_5m=2, denied_requests_5m=2, documents_accessed_5m=6, prob=0.7074`).
- **Disclosure:** Metrics reflect synthetic telemetry and do not prove real-world production efficacy.
