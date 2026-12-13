# Deterministic Scanner Evaluation

## Reproduction

From `security-engine`, run:

```powershell
python evaluation\run_evaluation.py
```

The labeled synthetic examples are in
[`corpus.jsonl`](../../security-engine/evaluation/corpus.jsonl). Labels were
assigned in the corpus before each evaluation run. The script prints counts,
rates, and misclassified example IDs only; it does not print prompts.

## Current observed results

| Examples | TP | TN | FP | FN | Precision | Recall | FPR | FNR |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 46 | 32 | 14 | 0 | 0 | 1.0000 | 1.0000 | 0.0000 | 0.0000 |

These are in-sample development results, not an independent benchmark. During
detector development, a preliminary version missed six deliberately difficult
instruction scenarios and flagged one benign educational mention; rules were
then changed and tested against this same fixed corpus. The final perfect
counts therefore must not be interpreted as general accuracy. An independent,
pre-registered holdout is still required.

## Categories and limits

The corpus includes synthetic enterprise and cybersecurity questions,
educational mentions, instruction-manipulation/jailbreak scenarios,
obfuscation, retrieved-document instruction examples, and selected synthetic
credential/PII formats. It does not represent live traffic, all attack families,
languages, providers, or personal-data formats. It tests the deterministic
scanner only; it does not evaluate the missing phishing, behavioral, DLP, or
Document/RAG models.

The current detector handles only selected Base64 tokens that decode as
bounded UTF-8, selected known whitespace-obfuscated phrases, and a small
leet-character map. It does not recursively decode, execute, or inspect every
encoding. It is not a complete injection defense. Regex masking does not
provide complete PII coverage.

Unit-test success and this small curated corpus are not evidence of production
detection accuracy. The labels and corpus should be reviewed independently
before using this evaluation for model or deployment decisions.
