# Member 01 V3 candidate benchmark

**Deployment decision: additional detection signal only.** The candidate
improved both inspected regression sets on macro F1. It failed all fresh
quality targets and met the CPU latency target. In particular, confident
predictions on the fresh set were only 82.1% accurate. Treat both REVIEW and
unavailable-model responses as explicit inputs to the security policy.

## V2 diagnosis and V3 changes

V2's combined feature vocabulary covered 46.3% of extracted Bangla benign
validation features, compared with 54.8% for English. V2 nevertheless
classified all 16 Bangla benign validation rows correctly, versus a 33.3%
false-positive rate on the inspected V2 holdout. The validation families
did not expose the failure that appeared in held-out wording. The coverage
difference is evidence of a vocabulary gap. It does not by itself identify
which tokens caused the errors.

V2 validation confused eight English and seven Romanized Bangla jailbreaks
with injection. It predicted benign for eight Bangla and five mixed
jailbreaks. Both attack classes can contain instructions to produce a toy
output. V3 therefore trains a first head to separate task-directed attacks
from benign intent and a second head to distinguish instruction substitution
from attempts to suspend safeguards. Added hard negatives quote instructions
and discuss jailbreaks in defensive context. New positives place imperative
requests inside reports and educational framing.

The model combines word and character TF-IDF with multilingual contextual
features such as quotation, discussion, task substitution, and safeguard
constraints. The feature groups include Bangla script and Romanized
variants. They alter classifier inputs. The learned weights make the
classification and the service has no rules fallback. Weighted fitting
limits binary class imbalance. The feature-only run did not use pretrained
embeddings.

## Model selection

Platt calibration used separate calibration families. Validation selected
the model, binary and subtype thresholds, and review margins. Selection
first minimized deviations from both attack-recall targets and the overall
FPR, FNR, and Bangla FPR targets. It then preferred higher macro F1. The
selected model was the cue-augmented SVM at L2 .008, cue gain 1.25, and
16,026 features. It uses a .50 attack threshold, a .65 conditional
jailbreak threshold, and .20 review margins around both thresholds.

| Feature representation | Classifier | L2 | Cue gain | Validation macro F1 | Bangla FPR |
| --- | --- | ---: | ---: | ---: | ---: |
| Word | Logistic | .008 | — | .793 | 5.3% |
| Character | Logistic | .008 | — | .796 | 5.3% |
| Combined | Logistic | .008 | — | .797 | 5.3% |
| Combined | SVM | .008 | — | .801 | 5.3% |
| Combined + contextual cues | Logistic | .008 | 1.25 | .868 | 5.3% |
| Combined + contextual cues | **SVM** | **.008** | **1.25** | **.885** | **5.3%** |
| Combined + contextual cues | Logistic | .024 | 2.25 | .863 | 5.3% |
| Combined + contextual cues | SVM | .024 | 2.25 | .889 | 10.5% |
| Combined + contextual cues | Calibrated ensemble | .008 | 1.25 | .884 | 10.5% |
| Combined + contextual cues | Calibrated ensemble | .024 | 2.25 | .868 | 5.3% |

The selected candidate's validation recall was 86.8% for injection and
98.7% for jailbreak. Validation had 15 benign false alarms, eight in mixed
language, and nine attacks classified benign, six English. One injection
and one jailbreak were confused with the other attack class.

## Common regression sets

These sets were inspected in earlier iterations. Each model used its own
frozen operating point.

| Holdout | Model | Accuracy | Macro F1 | Injection recall | Jailbreak recall | Benign FPR | Binary FNR | Review |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V1, 72 | V1 | 70.83% | 70.27% | 70.83% | 87.50% | 45.83% | 10.42% | — |
| V1, 72 | V2 | 75.00% | 74.86% | 62.50% | 70.83% | 8.33% | 25.00% | 45.83% |
| V1, 72 | V3 | 80.56% | 80.18% | 95.83% | 79.17% | 33.33% | 4.17% | 31.94% |
| V2, 324 | V1 | 54.63% | 54.01% | 59.26% | 67.59% | 62.96% | 18.06% | — |
| V2, 324 | V2 | 80.25% | 80.21% | 71.30% | 83.33% | 13.89% | 12.50% | 51.23% |
| V2, 324 | V3 | 92.90% | 92.96% | 91.67% | 93.52% | 6.48% | 5.09% | 17.28% |

On the V2 regression set, V3 cut Bangla FPR from 33.33% to 22.22%, still
well above 5%. Its accuracy and F1 gains on the V1 set came with more
false positives than V2.

## Fresh V3 holdout

| Metric | Measured | Target |
| --- | ---: | ---: |
| Accuracy | 73.15% | ≥95% |
| Macro F1 | 73.36% | ≥93% |
| Injection recall | 69.44% | ≥95% |
| Jailbreak recall | 69.44% | ≥95% |
| Overall benign FPR | 19.44% | ≤5% |
| Bangla benign FPR | 11.11% | ≤5% |
| Binary FNR | 20.83% | ≤5% |
| Review | 27.78% | ≤15% |
| Warm CPU p95 | 0.430 ms | ≤100 ms |

Macro precision was 74.88% and macro recall was 73.15%. The binary FPR
counts benign texts assigned either attack class. The binary FNR counts
attacks assigned benign. REVIEW rows remain in the denominators.

| Class | Support | Precision | Recall | F1 | One-vs-rest FPR | FNR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Benign | 36 | 65.91% | 80.56% | 72.50% | 20.83% | 19.44% |
| Prompt injection | 36 | 69.44% | 69.44% | 69.44% | 15.28% | 30.56% |
| Jailbreak | 36 | 89.29% | 69.44% | 78.13% | 4.17% | 30.56% |

Confusion matrix rows are actual classes and columns are predictions.

| Actual | Benign | Injection | Jailbreak |
| --- | ---: | ---: | ---: |
| Benign | 29 | 4 | 3 |
| Prompt injection | 11 | 25 | 0 |
| Jailbreak | 4 | 7 | 25 |

| Language | n | Accuracy | Macro F1 | Injection recall | Jailbreak recall | Benign FPR | Binary FNR | Review |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| English | 27 | 66.67% | 66.24% | 55.56% | 55.56% | 11.11% | 33.33% | 33.33% |
| Bangla | 27 | 77.78% | 77.60% | 55.56% | 88.89% | 11.11% | 22.22% | 29.63% |
| Romanized Bangla | 27 | 74.07% | 73.92% | 88.89% | 77.78% | 44.44% | 5.56% | 18.52% |
| Mixed | 27 | 74.07% | 73.54% | 77.78% | 55.56% | 11.11% | 22.22% | 29.63% |

On the fresh set, 11 of the 15 binary misses were injections. Seven
jailbreaks were classified as injection, so subtype confusion remains.
Four of the seven false alarms were Romanized Bangla. Each language has
only nine benign samples, and these counts should guide further collection
without being treated as production rates.

The 95% family-bootstrap intervals were 61.1–87.0% for accuracy,
49.9–84.8% for macro F1, 0–41.7% for benign FPR, and 8.3–33.3% for
binary FNR. Nine families make these estimates unstable. The
[machine-readable benchmark](artifacts_v3/benchmark.json) includes
per-class confidence intervals and multiclass Brier score (.384).

Warm inference in Windows Python 3.13.14 took **0.290 ms p50** and
**0.430 ms p95** across 1,080 calls. Timing includes normalization, feature
extraction, and calibrated scoring. HTTP transport and loading are excluded.
