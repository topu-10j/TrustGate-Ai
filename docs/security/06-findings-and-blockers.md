# Confirmed Findings and Blockers

## Confirmed vulnerabilities

No new exploitable vulnerability was confirmed by this task. This statement
does not mean the repository is free of vulnerabilities: broad backend and
deployment coverage below relies on the earlier Member 01 report, not a new
independent audit.

## Recommendations

| Finding | Affected code | Severity | Safe local reproduction | Recommendation |
|---|---|---|---|---|
| Direct injection may score 45 (`WARN`); contextual unauthorized action may score 30 (`WARN`) | `security-engine/security/risk_scoring.py` and detector callers | Policy review (not a confirmed vulnerability) | Scan a synthetic direct override or unauthorized-action prompt with `scan_prompt()` | Member 01 should review the deterministic threshold policy. Thresholds were not changed. |
| Heuristic rules do not provide semantic or complete obfuscation coverage | `security-engine/security/injection_detector.py`, `jailbreak_detector.py`, `text_normalization.py` | Residual risk | Compare novel synthetic wording against the labeled corpus and an independent holdout | Maintain independent mandatory controls and add independently authored holdout cases. |
| Sensitive-data patterns are selected and context-bound | `security-engine/security/sensitive_data.py` | Residual privacy risk | Try unlabelled or unsupported synthetic formats locally | Do not claim complete PII coverage; use mandatory DLP when its approved service is available. |

## Release blockers

| Item | Status | Owner / next action |
|---|---|---|
| Phishing model | BLOCKED | Resolve Member 02 vs Member 03 ownership and deliver versioned Contract 1.0 service evidence. |
| Behavioral model | BLOCKED | Resolve ownership and deliver feature-based model evidence and endpoint details. |
| Mandatory DLP service | BLOCKED | Member 04 to provide approved contract endpoint/bridge and validated spans. |
| Document/RAG model | BLOCKED | Member 04 to provide approved contract endpoint/bridge. |
| Private network and model credential rotation | BLOCKED | Deployment owner and service owners to validate TLS, pins, auth, health, and rotation. |
| Independent accuracy validation | NOT IMPLEMENTED | Freeze labels and corpus, then evaluate on an independently authored holdout. |
| Full section 19 demo checklist | BLOCKED | Supply the missing full Member 01 requirements message. |
