# Training & Evaluation Report — Phishing Detection (`phishing-mlp-1.0.0`)

## 1. Dataset Split Summary (Domain-Disjoint)
- **Train:** `1,680` records (`933` benign, `747` phishing, `1,395` domain groups)
- **Validation:** `360` records (`193` benign, `167` phishing, `305` domain groups)
- **Held-Out Test:** `360` records (`194` benign, `166` phishing, `311` domain groups)
- **Domain Overlap Across Splits:** `0` (`leakage_check.passed = true`)
- **Provenance:** 100% synthetic offline corpus (`is_synthetic: true`)

## 2. Held-Out Test Metrics (Tuned Validation Threshold = `0.50`)

| Metric | Observed Test Result |
|---|---|
| Precision | `1.0000` |
| Recall | `1.0000` |
| F1 | `1.0000` |
| FPR / FNR | `0.0000` / `0.0000` |
| Confusion Matrix | `TP=166, FP=0, TN=194, FN=0` |
| ROC-AUC / PR-AUC | `1.0000` / `1.0000` |
| Brier Score / ECE | `0.0000` / `0.0003` |
| Latency (mean / p50 / p95) | `0.7004 ms` / `0.6671 ms` / `1.1763 ms` |

- **Hardware:** `AMD64 / Intel64 Family 6 Model 142 Stepping 12, GenuineIntel / Windows`
- **Important Disclosure:** High scores reflect clean separability within the synthetic template distribution and must not be claimed as proof of real-world phishing immunity.
