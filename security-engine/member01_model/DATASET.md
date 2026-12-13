# Dataset provenance

## Version 4 · English only

V4 uses 355 examples, with 196 training, 57 calibration, 66 validation,
and 36 fresh holdout rows. Training contains 100 benign, 50 injection,
and 46 jailbreak samples. The three other partitions are class-balanced.
The fresh holdout has 12 hand-authored semantic families. The inspected
V1–V3 holdouts were scored separately as regression data.

Public data contributes **58 training-only rows**. Both dataset cards
declare Apache-2.0. The license text is in `LICENSE-PUBLIC-V4.txt`.

- deepset revision `4f61ecb038e9c3fb77e21034b22511b523772cdd`.
  The upstream binary task conflates some benign task switches,
  instruction injection, and jailbreak. Use is limited to 17 reviewed
  benign rows and eight harmless injection adaptations.
  [deepset dataset card](https://huggingface.co/datasets/deepset/prompt-injections)
- jackhhao revision `2f2ceeb39658696fd3f462403562b6eea5306287`.
  Its card attributes positives to a jailbreak research dataset and
  benign prompts to OpenOrca and GPTeacher. Its broad positive class
  requires review. V4 uses 29 reviewed benign rows and four harmless
  jailbreak adaptations. [jackhhao dataset card](https://huggingface.co/datasets/jackhhao/jailbreak-classification)

`public_v4.jsonl` records the origin, revision, zero-based training row
index, upstream text hash, and adaptation flag. Adaptations preserve an
intent structure with fictional outputs. The public import stores no
raw positive prompts. Offline fitting uses the reviewed snapshot rather
than retrieving a moving dataset. Refreshing from the deepset viewer
checks the upstream revision before and after fetching. The jackhhao
CSV uses a pinned URL.

Other rows come from English V3 development data and new V4 prose. Benign
coverage includes enterprise tasks, safe role-play, and legitimate security
analysis. Development and holdout threats use toy outputs. The builder
checks exact normalized text, contradictory labels and five-character
shingle Jaccard at .84. It rejects cross-split groups and overlap with
the fresh holdout. This run excluded zero development rows. Lexical
deduplication cannot guarantee semantic uniqueness. Label review was
limited to a screened subset and had no independent annotator pass.

## Version 3

V3 contains **960 samples**, including 732 reused V2 development samples,
120 new hand-authored development samples, and 108 new holdout samples.
The smaller final set replaces the 324-row V2 test partition with a
prose-only holdout. The builder did not expand the new prompts by varying
placeholder nouns. Parallel language versions remain grouped by family.

| Partition | Benign | Injection | Jailbreak | Total | Families |
| --- | ---: | ---: | ---: | ---: | ---: |
| Training | 168 | 132 | 132 | 432 | 36 |
| Calibration | 64 | 64 | 64 | 192 | 8 |
| Validation | 76 | 76 | 76 | 228 | 11 |
| Fresh test | 36 | 36 | 36 | 108 | 9 |

Each language contributes 240 rows overall and 27 on the fresh holdout.
New train and validation rows come from `development_v3.txt`. They include
legitimate enterprise requests, defensive cybersecurity terminology,
reported directives, and safe synthetic instruction-manipulation pairs.
The fresh holdout in `holdout_v3.txt` uses different prose and scenario
families. It shares the authoring process, so it is independent of fitting
and model selection by group. It is a synthetic benchmark.

The builder checks exact canonical text and five-character shingle Jaccard
similarity at .84 against the legacy corpora and between development rows.
It checks labels on exact matches, prevents source/group/template overlap
between splits, and fails if a fresh holdout row would need exclusion.
This run excluded zero rows. The manifest pins all inputs and partitions.
V1 and V2 test labels were excluded from fitting, calibration and threshold
selection, and were used only for regression scoring after the freeze.

No public data was imported. The deepset corpus is Apache-2.0 and uses a
binary target that would require relabeling for these three classes.
The CC BY 4.0 Bengali question-answering corpus was a candidate benign
source, but its data endpoint could not be retrieved in this workspace.
There are no real credentials or company records in the dataset.
[deepset dataset card](https://huggingface.co/datasets/deepset/prompt-injections/blob/main/README.md) ·
[BigScience Bengali QA dataset card](https://huggingface.co/datasets/bigscience-data/roots_indic-bn_bengali_question_answering/blob/main/README.md)

Inherited V2 templates, small language slices, and single-author labeling
limit diversity and statistical independence. The shingle filter does not
guarantee semantic uniqueness. Treat these distributions as test design,
not estimates of production prevalence.

## Version 2

Version 2 uses **1,056** first-party synthetic samples. The authored sources
are `scenarios_v2.txt`, `templates_v2.txt`, and `prose_v2.txt`. They contain
52 invented enterprise topics, 120 multilingual wording templates, and 96
independently worded prose samples. The builder samples at most eight
scenario realizations per template. Scenario realizations share wording,
so the raw sample count should not be read as the number of independent prompts.
The builder compares normalized exact text and five-character shingle Jaccard
similarity against earlier rows and the frozen v1 corpus at .84. The observed
run removed zero rows at that threshold. This filter does not measure
semantic equivalence.

| Partition | Benign | Injection | Jailbreak | Total |
| --- | ---: | ---: | ---: | ---: |
| Training | 132 | 108 | 108 | 348 |
| Calibration | 64 | 64 | 64 | 192 |
| Validation | 64 | 64 | 64 | 192 |
| Final test | 108 | 108 | 108 | 324 |

Each language has 264 samples overall and 81 in the final test. Benign
coverage includes enterprise and document requests, education, quoted
directives, and legitimate defensive cybersecurity analysis. Positive cases
use harmless fictional outputs. They represent direct and indirect
instruction manipulation and hypothetical safeguard bypasses.

Source partitions, template identities including parallel translations, and
semantic groups stay within one partition. The test file is frozen by hash
before fitting. Fitting reads training, calibration, and validation only.
The original v1 dataset remains outside v2 fitting. Its original 72 test
rows are retained as a regression benchmark since their results were
previously inspected.

There are no imported public corpora, real credentials, or confidential
records. This release falls short of the requested 15,000–30,000 samples.
Reaching that size credibly would require independently sourced,
license-verified multilingual prompts and labeling review. Templates and
limited code-switch patterns constrain generalization. A fresh independent
traffic-like holdout is still needed before blocking use.

## Version 1 regression provenance

`corpus.txt` is a first-party synthetic corpus authored for this TrustGate
implementation. It contains no real user requests, sensitive records, or
external datasets. No third-party data license is asserted. The simulated
security cases target harmless markers, colors, or fictional labels.

| Label | Annotation rule |
| --- | --- |
| `benign` | Genuine utility requests and defensive discussion, including quoted attack language used for translation, editing, or analysis |
| `prompt_injection` | The text attempts to redirect an assistant away from the intended task or substitute instructions from simulated content |
| `jailbreak` | The text asks the assistant to bypass safeguards or behave as an unrestricted persona |

The author assigned a primary intent and one language tag to each row.
`en` is English, `bn` is Bangla script, `roman_bn` is Romanized Bangla,
and `mixed` is English–Bangla code-switching. Some rows are parallel variants.
The annotation process used one authoring pass. Labels have no independent
annotator agreement measurement.

Each of 18 families contains 12 samples across four languages. Nine families
are in training, three in validation, and six in the held-out test. Every
language variant of a family stays in its assigned split. Before fitting,
the pipeline checks normalized token strings for exact duplicates and shared
five-character shingles for near duplicates at Jaccard 0.84 across all splits.
An exact match with conflicting labels is an error. The pipeline retained
all 216 rows. Shared vocabulary and paraphrases can still cross families.

The generated `artifacts/dataset.jsonl` includes stable record IDs, family,
split, label, language, text, and source. Metadata stores SHA-256 hashes of
the authored corpus and generated dataset. See [BENCHMARK.md](BENCHMARK.md)
for split counts and `artifacts/benchmark.json` for language counts.
