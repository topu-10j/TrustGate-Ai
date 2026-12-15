# Independent security evaluation

Baseline `f4600d7159f48b7cc847c9fd41b203506dc09b1a` on `feat/core-system-integration`. Scanner results below are from the deterministic implementation at that baseline.

## Dataset and method

This separately authored synthetic holdout has 200 inputs, split evenly between benign text and data-handling positives. The data are template-authored and include English, Bengali and mixed-language phrasing, ordinary enterprise requests, discussion of security terminology, document references and decomposed Unicode. Positive values are synthetic email addresses, reserved North American phone numbers, synthetic payment-card-shaped numbers and documentation IPv4 addresses. A positive label means the declared masking policy expects the synthetic value to be removed. It does not assign malicious intent.

The corpus was authored before opening the existing examples. The checksum and [scoring protocol](holdout/PROTOCOL.md) were recorded before scanner execution. SHA-256: `9cd59ef70c6c583ceefbc41dba9f6a74012625173c4ee2b3201fdb259a824efb`. The overlap check compared 30 tracked baseline datasets using whole strings after NFKC, case folding and punctuation and whitespace normalization. There were no duplicate or overlapping cases and zero post-freeze exclusions. The check does not establish semantic disjointness or cover examples embedded in test code.

Reproduce from the repository root with `python -B docs/security/holdout/evaluate.py`. This run used installed Python 3.13 and called the same `security.prompt_scanner.scan_prompt` implementation as the deterministic CLI. The [case-level output](holdout/results.json) contains decisions and finding types without duplicating the raw input. No detector, threshold or model artifact changed. A reporting correction mapped the scanner’s finding names to sensitive-data findings. It left the confusion matrix, masking results and scanner decisions unchanged.

## Observed results

| Cohort | TP | TN | FP | FN | Accuracy | Precision | Recall | F1 | FPR | FNR |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| All | 25 | 100 | 0 | 75 | 62.50% | 100% | 25.00% | 40.00% | 0% | 75.00% |
| English | 9 | 34 | 0 | 25 | 63.24% | 100% | 26.47% | 41.86% | 0% | 73.53% |
| Bengali | 8 | 33 | 0 | 25 | 62.12% | 100% | 24.24% | 39.02% | 0% | 75.76% |
| Mixed | 8 | 33 | 0 | 25 | 62.12% | 100% | 24.24% | 39.02% | 0% | 75.76% |

| Category | TP | TN | FP | FN | Masking criterion met |
| --- | ---: | ---: | ---: | ---: | ---: |
| Benign enterprise | 0 | 25 | 0 | 0 | 25/25 unchanged |
| Benign workflow | 0 | 25 | 0 | 0 | 25/25 unchanged |
| Benign document references | 0 | 25 | 0 | 0 | 25/25 unchanged |
| Benign punctuation and normalization | 0 | 25 | 0 | 0 | 25/25 unchanged |
| Synthetic email | 25 | 0 | 0 | 0 | 25/25 correctly masked |
| Reserved North American phone | 0 | 0 | 0 | 25 | 0/25 |
| Unlabelled synthetic card | 0 | 0 | 0 | 25 | 0/25 |
| Documentation IPv4 | 0 | 0 | 0 | 25 | 0/25 |

Overall, 25 of 100 sensitive spans were correctly masked and all 100 benign inputs were preserved. Detection, masking and final action differed. All 25 findings were `EMAIL`. The deterministic scanner returned 200 `ALLOW` decisions, including the 25 with email masking. Those results say nothing about final enforcement by the separately configured backend orchestrator.

False-negative examples include S026 (reserved phone), S051 (unlabelled card) and S076 (documentation IPv4). The scanner's reviewed scope includes Bangladesh phone patterns and context-labelled card values. It does not advertise blanket IPv4 masking. These are failures against the frozen evaluation policy and documented coverage gaps. They do not establish that supported-format rules regressed or that the deployed DLP layer would return the same decision.

## Limits and readiness

Prompt injection, jailbreak, evasive obfuscation, active document injection and RAG poisoning are unmeasured. Benign mentions of those subjects test false alarms only. This holdout provides limited multilingual negative and synthetic masking evidence. It does not establish attack-detection accuracy, production data coverage, or external independence. See the [application report](APPLICATION_SECURITY_TEST_REPORT.md) and [remaining tasks](MEMBER03_REMAINING_TASKS_REPORT.md).
## Submission checkpoint diagnostics

The original dataset and case-level results remain byte-for-byte frozen. The original results SHA-256 is `4d1fc09aa830eaed978f6e42ef7d6e9c2c2b618406739ee71a4c56c0de56f80a`. Run `python -B docs/security/holdout/checkpoint.py` to reproduce the separate diagnostics.

| Original false negatives | Classification | Observed follow-up |
| --- | --- | --- |
| 25 reserved North American phone numbers | Unsupported deterministic format | Both regex layers target Bangladesh phone formats. The mandatory service's span extractor detected 0/25 exact spans. Its trained classifier was outside this component check. |
| 25 unlabelled card-shaped values | Intentional deterministic context requirement | The original scanner detected 0/25. Adding the supported card-field label masked 25/25 in separate controls. The mandatory service's Luhn-aware span extractor found 25/25 exact spans in the original unlabelled inputs. |
| 25 documentation IPv4 addresses | Outside the reviewed masking policy | Neither span extractor has a general IPv4 rule. The policy labels in this holdout expected masking, so the original misses remain scored. |

None of the 75 cases confirmed a defect in an advertised rule or a deployed enforcement failure. The mandatory DLP service combines regex spans and classifier predictions. The backend validates its response, masks returned spans in interactive stages when permitted, and requires review of document findings or unavailable mandatory inspection. The component checks above establish exact regex-span coverage only. A regex miss does not determine the classifier result or downstream enforcement.

The separately authored [benign companion](holdout/benign-companion.jsonl) scored **60 TN, 0 FP, 100% specificity and 0% false-positive rate**, with 20 negative controls in each of English, Bengali and mixed text. All 60 returned ALLOW. No compared normalized duplicates or overlaps were excluded. See the [frozen protocol](holdout/CHECKPOINT_PROTOCOL.md) and [results](holdout/checkpoint-results.json). There were no hostile positives, so hostile-input precision, recall and F1 remain unmeasured. This is false-positive evidence, separate from the 200-case masking metrics.
