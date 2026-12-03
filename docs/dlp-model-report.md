# DLP Ownership Handoff and Current Status

Assessment date: 2026-12-04

## Current data audit

`security-engine/datasets/dlp_dataset.csv` has the expected `text,label` header.
The checked-in dataset contains **3 rows**, **3 unique normalized examples**,
and **0 exact normalized duplicates**. Numeric label counts are **0:1** and
**1:2**. The dataset does not define what either label means, identify data
provenance, or provide feature-level labels when one example contains multiple
sensitive-data categories.

The audit command is:

```powershell
Set-Location security-engine
python dlp_dataset.py
```

It reports only aggregate counts, not example text. It correctly marks the
current dataset as not ready for a train/validation/test split.

## Implemented data safeguards

The following describes the existing `dlp_dataset.py` helper committed in
`61324b794fa6e78620fe5e64817b6bc08b561eca` **before the updated team-ownership
instruction**. Dataset creation, cleaning/labeling, model architecture,
training, evaluation, and inference API are Member 04 deliverables. Member 03
will not expand or recreate these components. Member 04 should review this
existing helper and decide whether it belongs in the Member 04 implementation.

`security-engine/dlp_dataset.py` uses only the Python standard library and:

- requires exactly `text,label` columns and non-empty text;
- accepts only binary labels `0` and `1`;
- trims text and detects duplicates after NFKC normalization, case-folding,
  and whitespace normalization;
- reports duplicate rows and conflicting-label duplicates without printing
  source text;
- refuses to split data containing duplicates;
- uses a seeded, stratified split and requires at least three unique rows per
  label so every label is represented in train, validation, and test.

The split utility is tested on synthetic fixtures for determinism, disjoint
partitions, label representation, malformed rows, invalid labels, and
duplicate/conflicting examples.

## Model status

**No custom model has been defined or trained. No metrics are available.**
Training on the current three-row file would produce an overfit model and
misleading evaluation results. The label meaning and data provenance are also
unknown. No confusion matrix, precision, recall, F1-score, or benchmark result
is claimed.

The defensible current inference baseline is the existing deterministic
security scanner (`security.prompt_scanner.scan_prompt` and the authenticated
backend `/api/security/scan` route). It is rule-based and is not a DLP ML model
or a general-purpose classification API.

## Member 03 integration handoff

1. Wait for Member 04's approved dataset, documented labels, model artifact,
   evaluation results, and inference API contract.
2. Review the shared contract for authentication, validation, result schema,
   risk/severity mapping, timeout/error behavior, and sensitive-data handling.
3. Add only the integration and compatibility tests required by that contract;
   do not add another dataset, training pipeline, model, or inference service.
