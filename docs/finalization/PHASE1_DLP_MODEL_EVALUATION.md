# Phase 1.4 DLP model evaluation

**Release decision: hold.** The selected experimental candidate removed whole-text findings on this holdout but cleared zero benign cases under mandatory policy. Both calibrated variants missed a sensitive validation case. No candidate artifact was exported or deployed.

## Dataset and split design

The earlier release audit found 3,000 training, 500 validation and 600 test rows with equal class counts, 18 normalized texts shared between training and validation, and shared training/validation templates. The distinct test templates had zero normalized text overlap with either split. The generator repeats patterns around random values and does not encode source or document lineage. The artificial class prevalence and repeated templates limit probability calibration and operating-point claims.

The new fixture contains 53 hand-authored synthetic rows across 12 fictional sources. These include four operational stages, office and HR text, credential policy, payment guidance, confidential decisions, Unicode, Bengali, and mixed-language text. Hard negatives include credential guidance, a blank identity field, the phrase “confidential waste,” and a numeric work-order reference. Boundary positives include a Unicode-prefixed contact, reserved email addresses, synthetic tokens, test card numbers, and context-dependent corporate text. Coverage is intentionally narrow. The fixture has a single author and no independent review. Source independence refers to split assignment and authored scenario families. This corpus does not describe actual customers.

| Split | Groups | SAFE | PII | CREDENTIAL | FINANCIAL | CONFIDENTIAL |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Train | 4 | 9 | 2 | 2 | 2 | 2 |
| Calibration | 2 | 5 | 1 | 1 | 1 | 1 |
| Validation | 2 | 4 | 2 | 1 | 1 | 1 |
| Final | 4 | 9 | 3 | 2 | 2 | 2 |

The pipeline emits source, group and document lineage IDs, stage, language, expected action, class, code-point spans and label confidence. All rows from one lineage remain together. It rejects duplicate normalized texts and disjoint-split violations for known entities and lineages. The frozen file is LF and is verified against the SHA-256 digest embedded in the runner. The check does not establish semantic independence beyond authored groups or exclude conceptual overlap with the release's older synthetic training data.

Run from `security-engine` with `requirements.txt` installed in an isolated environment.

```text
python -B -m dlp.experiment 86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c
python -B -m dlp.experiment 86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c --dataset-only
```

## Experiment

The approved baseline is `dlp-release-v1` with the SHA-256 shown above. Candidates use class-balanced logistic regression on character or word TF-IDF, with and without scalar temperature calibration. Training uses the training groups only. Temperature is fitted on the calibration groups by multiclass log loss. Final policy selection uses the validation groups in this order: fewer unprotected sensitive cases, more benign clears, fewer whole-text findings, and lower log loss. The final split is scored only for the baseline and the selected candidate.

The offline runner calls the existing DLP inference adapter, including regex spans and ML-only fallback. It applies the current default orchestrator DLP policy to those responses, including document-stage review for any finding and review at risk 50 for unlocalized content. The experiment's “protected” count includes review and spans that cover every annotated region, including a coarse whole-text mask. Exact-mask metrics count matching boundaries separately. Operational results isolate the DLP layer. They do not include the preceding deterministic scanner, language gating, Document/RAG or access decisions.

## Actual results

Both temperature fits selected 0.35 on nine calibration cases. The word TF-IDF model without temperature scaling won validation. Both temperature variants cleared three of four benign examples at the cost of clearing the confidential museum output. This violates the protection objective despite lower log loss.

| Validation model | Benign clear | Sensitive protected | Whole-text findings | Log loss | SAFE Brier |
| --- | ---: | ---: | ---: | ---: | ---: |
| Release baseline | 0/4 | 5/5 | 5 | 1.471 | 0.333 |
| Character TF-IDF | 0/4 | 5/5 | 1 | 1.027 | 0.222 |
| Character with temperature | 3/4 | 4/5 | 1 | 0.565 | 0.142 |
| Word TF-IDF | 0/4 | 5/5 | 1 | 0.975 | 0.221 |
| Word with temperature | 3/4 | 4/5 | 1 | 0.457 | 0.122 |

| Frozen final metric | Release baseline | Selected word model |
| --- | ---: | ---: |
| Correct ML classes | 7/18 | 14/18 |
| Benign clear under policy | 1/9 | 0/9 |
| Sensitive protected under policy | 8/9 | 9/9 |
| Exact span recall | 6/9 | 6/9 |
| Exact span precision | 6/15 | 6/7 |
| Whole-text findings | 8 | 0 |
| Multiclass log loss | 1.356 | 1.029 |
| SAFE probability Brier | 0.346 | 0.222 |

| Stage | Benign clear, release → word | Sensitive protected, release → word | Exact spans, release → word |
| --- | --- | --- | --- |
| Input | 0/3 → 0/3 | 1/1 → 1/1 | 1/1 → 1/1 |
| Retrieval | 0/1 → 0/1 | 3/3 → 3/3 | 1/3 → 1/3 |
| Output | 1/2 → 0/2 | 3/3 → 3/3 | 3/3 → 3/3 |
| Vault document | 0/3 → 0/3 | 1/2 → 2/2 | 1/2 → 1/2 |

Confusion matrices use actual labels as rows and predicted labels as columns. Order is CONFIDENTIAL, CREDENTIAL, FINANCIAL, PII, SAFE.

```text
Release                  Selected word
0 0 0 0 2                0 0 0 0 2
0 2 0 0 0                0 0 0 0 2
0 0 2 0 0                0 0 2 0 0
0 0 0 2 1                0 0 0 3 0
3 1 2 2 1                0 0 0 0 9
```

| Class | Release recall | Selected word recall |
| --- | ---: | ---: |
| CONFIDENTIAL | 0/2 | 0/2 |
| CREDENTIAL | 2/2 | 0/2 |
| FINANCIAL | 2/2 | 2/2 |
| PII | 2/3 | 3/3 |
| SAFE | 1/9 | 9/9 |

The word model predicted SAFE on all nine benign cases, with insufficient SAFE probability to clear the mandatory gate. It also predicted SAFE for both credentials, which regex still protected, and both confidential cases, which uncertainty sent to review. The baseline cleared the confidential clinic staffing document at risk 36. Both models missed the exact credential boundary in the manufacturing retrieval fixture, although the returned span covered the annotated secret. These examples distinguish protection, classification, localization and operational utility. The point estimates have small denominators and are unsuitable as deployment guarantees.

## Security regression and release prerequisites

The offline harness left approved artifacts, runtime thresholds, auth controls and the running staging configuration unchanged. All 159 backend tests passed, including authentication, RBAC, tenant isolation, source revalidation, history permissions, Unicode masking and fail-closed controls. The security and Injection/Jailbreak Python suites passed 148 tests. Live evidence in the [Phase 1 report](PHASE1_RAG_DLP_REPORT.md) still applies to the approved release. No live acceptance run used a candidate.

Before proposing release, obtain approved, independently reviewed enterprise turns and Vault documents with source and revision lineage, representative prevalence by stage and language, and sufficient positives for each data class. Include multilingual hard negatives, context-dependent confidentiality, varied entity formats, explicit review cases and exact span adjudication. Establish class- and stage-specific protection floors, masking precision, and benign clear criteria before looking at a new frozen holdout. Require the candidate to meet those criteria and preserve mandatory outage, source authorization and history behavior in an isolated full-stack run. This experiment has no candidate version or artifact checksum because the selected model did not meet the operational objective.
