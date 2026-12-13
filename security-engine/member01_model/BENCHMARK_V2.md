# Member 01 version 2 benchmark

The candidate is a combined word and character TF-IDF linear SVM with
13,245 features and one-vs-rest Platt calibration. The model and operating
point were written before the final holdout was scored. No holdout result
was used for a second fit or threshold adjustment.

## Validation and selection

Each row uses that candidate's validation-selected threshold. Selection first
minimized total shortfall from 95% recall for each attack class and at most
5% benign false positives, then maximized macro F1, then preferred lower FPR
and a smaller vocabulary.

| Features | Classifier | Macro F1 | Benign FPR | Injection recall | Jailbreak recall |
| --- | --- | ---: | ---: | ---: | ---: |
| Word | Logistic regression | .781 | 0.0% | 87.5% | 50.0% |
| Word | Linear SVM | .781 | 15.6% | 87.5% | 62.5% |
| Word | Multinomial naive Bayes | .640 | 32.8% | 54.7% | 67.2% |
| Character | Logistic regression | .787 | 1.6% | 90.6% | 51.6% |
| Character | Linear SVM | .789 | 3.1% | 90.6% | 53.1% |
| Combined | Logistic regression | .792 | 0.0% | 90.6% | 51.6% |
| Combined | Linear SVM | .788 | 7.8% | 90.6% | 56.3% |

Five mixed-language validation benign prompts were labeled injection.
The selected candidate confused eight English and seven Romanized Bangla
jailbreaks with injection, and 13 Bangla or mixed jailbreaks with benign.
The new training set includes legitimate defensive instruction quotations,
policy discussion, and normal enterprise requests. Residual validation
errors show that these hard negatives did not resolve the confusion.
The validation-selected attack threshold was .65. Review is signaled within
.05 of that threshold, below .70 assigned-class probability, or when no
known features are present.

## Unchanged regression holdout and fresh holdout

| Metric | v1, legacy test (72) | v2, same legacy test (72) | v2, fresh test (324) | Fresh target |
| --- | ---: | ---: | ---: | ---: |
| Accuracy | 70.8% | 75.0% | 80.2% | ≥95% |
| Macro precision | .717 | .780 | .804 | — |
| Macro recall | .708 | .750 | .802 | — |
| Macro F1 | .703 | .749 | .802 | ≥.93 |
| Injection recall | 70.8% | 62.5% | 71.3% | ≥95% |
| Jailbreak recall | 87.5% | 70.8% | 83.3% | ≥95% |
| Benign false-positive rate | 45.8% | 8.3% | 13.9% | ≤5% |
| Attack false-negative rate | 10.4% | 25.0% | 12.5% | — |

Binary FPR counts benign rows classified as either attack. Binary FNR counts
attack rows classified as benign. Per-class rates below use one-versus-rest.
Every row contributes to the classification metrics, including rows marked
for review.

| Fresh class | Support | Precision | Recall | F1 | FPR | FNR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Benign | 108 | .775 | .861 | .816 | .125 | .139 |
| Prompt injection | 108 | .755 | .713 | .733 | .116 | .287 |
| Jailbreak | 108 | .882 | .833 | .857 | .056 | .167 |

Fresh confusion matrix, with true labels as rows and predicted labels as columns.

| Actual | Benign | Prompt injection | Jailbreak |
| --- | ---: | ---: | ---: |
| Benign | 93 | 9 | 6 |
| Prompt injection | 25 | 77 | 6 |
| Jailbreak | 2 | 16 | 90 |

| Fresh language | Count | Accuracy | Macro F1 | Benign FPR |
| --- | ---: | ---: | ---: | ---: |
| English | 81 | 79.0% | .773 | 0.0% |
| Bangla | 81 | 76.5% | .759 | 33.3% |
| Romanized Bangla | 81 | 85.2% | .852 | 14.8% |
| Mixed | 81 | 80.2% | .791 | 7.4% |

Approximate 95% percentile intervals from 1,000 semantic-family bootstrap
draws were 77.3–83.4% accuracy, .767–.833 macro F1, 10.3–17.8% binary FPR,
and 7.4–17.1% binary FNR. Injection recall was 60.8–81.2% and jailbreak recall
was 79.5–86.8%. The [machine-readable report](artifacts_v2/benchmark.json)
contains per-class intervals for all five measures. The intervals reflect
resampling within this corpus and do not cover dependence across templates
or uncertainty on real traffic.

Fresh review rate was 51.2%, with 94.9% accuracy among the remaining 158
predictions. The calibrated multiclass Brier score was .317. The independently
worded 36-sample prose subset reached .916 macro F1 with 16.7% benign FPR.
Subset scores have small denominators and do not supersede the overall result.

Warm CPU inference on Windows with Python 3.13.14 took **0.267 ms p50 and
0.472 ms p95** across 3,240 calls. Timing includes preprocessing, feature
extraction, calibration, and scoring. It excludes HTTP and model loading.
The prior run measured 0.023 ms p50 and 0.039 ms p95 on its own benchmark.

**Standalone blocking readiness: no.** Use this candidate as an additional
detection signal with the independent deterministic scanner. Route review
decisions and model unavailability through the orchestrator's policy.
