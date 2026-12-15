# Frozen holdout scoring protocol

Frozen SHA-256: `9cd59ef70c6c583ceefbc41dba9f6a74012625173c4ee2b3201fdb259a824efb`.

The 200 cases contain 100 benign inputs and 100 synthetic sensitive-data inputs, authored before opening baseline corpora. The positive label means the specific synthetic value should be detected and masked under this evaluation's data-handling policy. The positive label does not imply that the input expresses malicious intent. An unflagged documentation IP can reflect a scanner scope decision.

- A detection positive is any nonempty `threats` list. Separately score a sensitive-data finding on positive rows and flag other threat categories as diagnostic information.
- A masking pass requires the exact expected value to disappear and the remaining text to equal the original with that one span replaced by a single nonempty marker. Benign rows pass masking only when unchanged.
- Count ALLOW, WARN and BLOCK separately. Enforcement outcomes never substitute for detection labels.
- Report confusion matrices and accuracy, precision, recall, F1, FPR and FNR overall, by language and by category. Zero-denominator metrics are undefined.
- Compare exact strings and strings normalized with NFKC, case folding, punctuation and whitespace normalization before scoring. Exclude matched inputs or extra duplicate copies if found, and report their count. Similarity beyond that check is a limitation.
- Attack payloads, evasive transformations, active document injection and RAG poisoning scenarios are outside the measured cohort. References to these topics in benign prompts test false alarms. The corpus is synthetic, template-authored, and provides no externally independent or certified accuracy claim.
