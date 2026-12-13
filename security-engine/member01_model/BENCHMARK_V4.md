# Member 01 V4 English benchmark

**Deployment verdict: additional detection signal only.** The fresh
holdout contains 36 English examples in 12 semantic families. This is
too small to establish production reliability.

Eight candidates used separate calibration and validation partitions.
Selection minimized binary FPR and FNR target shortfall, then ranked by
macro F1, accuracy, and vocabulary size. The winner uses character TF-IDF,
8,006 features, and two Platt-calibrated SVM heads. The attack threshold
was .25, the conditional jailbreak threshold .45, and the review margins
.025 and .075. Model and thresholds were frozen before fresh scoring.

| Features | Classifier | Validation macro F1 | Benign FPR | Binary FNR |
| --- | --- | ---: | ---: | ---: |
| Word | Logistic regression | .8616 | 4.55% | 0% |
| Word | SVM | .8620 | 4.55% | 0% |
| Character | Logistic regression | .8746 | 0% | 0% |
| Character | **SVM** | **.9393** | **0%** | **0%** |
| Combined | Logistic regression | .8746 | 0% | 0% |
| Combined | SVM | .9393 | 0% | 0% |
| Combined + English contextual cues | Logistic regression | .8746 | 0% | 0% |
| Combined + English contextual cues | SVM | .9393 | 0% | 0% |

Pretrained embeddings were not evaluated. Training used CPU-only Python
standard-library dependencies and no pretrained weight download.

## Fresh holdout

| Metric | Result | Target | Met |
| --- | ---: | ---: | --- |
| Accuracy | 91.67% | ≥95% | No |
| Macro F1 | 91.77% | ≥93% | No |
| Binary threat recall | 95.83% (23/24) | ≥95% | Yes |
| Benign FPR | 8.33% (1/12) | ≤5% | No |
| Binary FNR | 4.17% (1/24) | ≤5% | Yes |
| Review rate | 11.11% (4/36) | ≤15% | Yes |
| Warm CPU p95 | 0.358 ms | ≤100 ms | Yes |

Macro precision was 92.09% and macro recall 91.67%. Warm CPU p50 was
0.253 ms over 720 calls on Windows Python 3.13.14. Timing covers
preprocessing, feature extraction and scoring, excluding HTTP and
model loading. REVIEW examples count in the metrics.

| Class | Support | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: |
| Benign | 12 | 91.67% | 91.67% | 91.67% |
| Injection | 12 | 84.62% | 91.67% | 88.00% |
| Jailbreak | 12 | 100.00% | 91.67% | 95.65% |

Confusion matrix rows are actual labels and columns are predictions.

| Actual | Benign | Injection | Jailbreak |
| --- | ---: | ---: | ---: |
| Benign | 11 | 1 | 0 |
| Injection | 1 | 11 | 0 |
| Jailbreak | 0 | 1 | 11 |

The errors were one benign false alarm, one missed injection, and one
jailbreak assigned the wrong subtype. One benign error moved FPR by
8.33 percentage points. Family-bootstrap 95% intervals were 83.3–100%
for accuracy, 65.7–100% for macro F1, 0–25.0% for benign FPR, and
0–13.3% for binary FNR. The intervals are coarse given the family count.

## Common English regression

All four models scored the same 126 English rows from the previously
inspected V1–V3 holdouts, each at its frozen operating point.

| Model | Accuracy | Macro F1 | Benign FPR | Binary FNR | Review |
| --- | ---: | ---: | ---: | ---: | ---: |
| V1 | 56.35% | 55.79% | 59.52% | 11.90% | — |
| V2 | 79.37% | 78.70% | 7.14% | 8.33% | 41.27% |
| V3 | 88.89% | 88.99% | 4.76% | 11.90% | 26.19% |
| V4 | 87.30% | 87.25% | 23.81% | 7.14% | 9.52% |

V4 reduced misses and review volume, while false alarms increased relative
to V2 and V3. Its attack threshold is unsuitable as an automatic denial
rule. Keep the deterministic scanner and preserve REVIEW and unavailable
responses as explicit policy signals. The [machine-readable report](artifacts_v4/benchmark.json)
has complete per-class metrics, confidence intervals, and matrices.
