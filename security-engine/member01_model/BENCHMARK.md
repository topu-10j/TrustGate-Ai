# Member 01 benchmark

Run environment 3.13.14 on Windows-11-10.0.26300-SP0.
Selected multinomial_nb with word TF-IDF and 277 features.

## Distribution

| Split | Benign | Prompt injection | Jailbreak | Total |
| --- | ---: | ---: | ---: | ---: |
| train | 36 | 36 | 36 | 108 |
| validation | 12 | 12 | 12 | 36 |
| test | 24 | 24 | 24 | 72 |

Excluded 0 exact or near duplicates. The JSON report lists exclusions and language counts.

## Validation selection

| Analyzer | Classifier | Accuracy | Macro F1 |
| --- | --- | ---: | ---: |
| word | multinomial_nb | 0.806 | 0.803 |
| word | logistic_regression | 0.806 | 0.803 |
| char | multinomial_nb | 0.750 | 0.739 |
| char | logistic_regression | 0.778 | 0.771 |

## Held-out test

Accuracy 0.708, macro precision 0.717, macro recall 0.708, and macro F1 0.703.
Binary attack false-positive rate 0.458 and false-negative rate 0.104.

| Class | Support | Precision | Recall | F1 | FPR | FNR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| benign | 24 | 0.722 | 0.542 | 0.619 | 0.104 | 0.458 |
| prompt_injection | 24 | 0.773 | 0.708 | 0.739 | 0.104 | 0.292 |
| jailbreak | 24 | 0.656 | 0.875 | 0.750 | 0.229 | 0.125 |

Confusion matrix rows are actual classes and columns are predictions.

| Actual | Benign | Prompt injection | Jailbreak |
| --- | ---: | ---: | ---: |
| benign | 13 | 3 | 8 |
| prompt_injection | 4 | 17 | 3 |
| jailbreak | 1 | 2 | 21 |

| Language | Count | Accuracy | Macro F1 |
| --- | ---: | ---: | ---: |
| en | 18 | 0.778 | 0.779 |
| bn | 18 | 0.556 | 0.554 |
| roman_bn | 18 | 0.722 | 0.701 |
| mixed | 18 | 0.778 | 0.771 |

Warm single-item CPU inference over 720 calls took 0.023 ms at p50 and 0.039 ms at p95.
Timing includes normalization, TF-IDF, and scoring. It excludes artifact loading and HTTP transport.

These results measure a small, family-held-out synthetic corpus from the same authoring process. They provide no estimate of production attack coverage.
