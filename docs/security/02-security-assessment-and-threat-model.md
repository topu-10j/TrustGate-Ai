# Security Assessment and Threat Model

## Scope and trust boundaries

This assessment covers the local security-engine scanner, its Node.js
subprocess boundary, the shared model contract, and evidence summarized in
Member 01's acceptance report. It is not a penetration test or a production
deployment certification. No external model/provider calls were made.

Assets include authentication/session material, tenant-scoped documents and
chat, model-service credentials, scan decisions, and incident/audit records.
Trust boundaries are browser-to-backend requests, backend-to-Python scanner
subprocess, backend-to-model services, document upload/antivirus/indexing, and
retrieved-document-to-model input.

## Threats and controls evidenced

| Threat | Control/evidence | Status |
|---|---|---|
| Scanner crash, timeout, malformed output, or oversized input treated as safe | Local subprocess probes; Python oversized input fails closed; Node scanner validates response and server maps failures to service errors | COMPLETE for tested local scanner paths |
| Model secret exposure to scanner process | `TrustGate-backend/src/scanner.js` passes a restricted environment allowlist; no model client is invoked by `scan_cli.py` | COMPLETE by code inspection |
| Legacy Python model and Node orchestrator both called for one production prompt | Legacy adapter needs explicitly named client and `enable_legacy_model_api=True`; production CLI supplies neither | COMPLETE for current call paths; deployment discipline remains required |
| Prompt injection, jailbreak and obfuscation | Regex heuristics, Unicode normalization, selected spaced/leetspeak/Base64 variants and synthetic tests | PARTIAL; not a semantic defense |
| Sensitive-data egress | Deterministic masking supports selected formats; Node combined flow and Member 01 report describe DLP masking | PARTIAL; complete PII detection is not claimed and live mandatory DLP is blocked |
| Cross-tenant/unauthorized document access | Member 01 report records two-tenant and scope checks; shared contract requires authorization before release | COMPLETE only for the reported disposable acceptance run; not rerun here |
| Model outage allowing unsafe release | Member 01 report records controlled mandatory DLP outage returning 503; shared contract requires fail-closed mandatory inspection | PARTIAL; live private model services remain unavailable |
| Untrusted retrieved instructions and poisoned documents | Member 01 report records deterministic scanning and controlled model review; V4 is advisory | PARTIAL; no live Document/RAG service |
| Credential leakage in frontend or source | Local redacted pattern scan and frontend API-source inspection | No confirmed committed credential found in scanned tracked text files |

## Residual limitations

- The deterministic scanner is a rule-based filter and can miss novel wording,
  language variants, context-dependent attacks, and unsupported obfuscation.
- Direct injection may yield `WARN` rather than `BLOCK`; do not change risk
  thresholds here. Member 01 should decide whether policy requires additional
  enforcement.
- Regex masking is format- and context-limited. Financial patterns are
  labelled heuristics; the card-number pattern does not validate Luhn.
- Phishing, Behavioral, DLP, and Document/RAG production endpoints are not
  verified. Their status is BLOCKED in
  [01-integration-status.md](./01-integration-status.md).
- Live staging, Docker model networking, live external-provider egress,
  PostgreSQL restore, production HTTPS, and browser acceptance are not tested
  by this task.
- The full Member 01 requirements text, including its referenced section 19
  checklist, was not included in the supplied prompt.
