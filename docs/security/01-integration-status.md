# Integration and Model Status

## Legacy Python model adapter

**Status: PARTIAL; production scanner path verified isolated.**

- `security-engine/security/model_api.py` implements the older text-only
  `/predict/orchestrator` contract. Repository search finds imports only in
  the Python security engine and its tests; the backend invokes
  `security-engine/scan_cli.py`, not this adapter.
- `analyze_prompt()` now requires both `enable_legacy_model_api=True` and a
  specifically named `legacy_model_api_client` before it will use this
  compatibility path. The default `scan_prompt()` call provides neither.
- The scanner subprocess environment in
  `TrustGate-backend/src/scanner.js` is restricted to OS/runtime variables;
  `MODEL_API_BASE_URL`, `MODEL_API_KEY`, and provider credentials are not
  forwarded.
- The Node.js combined orchestrator is separate and is not modified here.
  The legacy adapter must remain disabled in production and must not run
  alongside that orchestrator.
- Targeted test: `security-engine/tests/test_model_api.py`, 24 passed,
  including the explicit opt-in requirement.

## Scanner compatibility and failures

**Status: COMPLETE for local scanner probes; backend contract checked
statically.**

- `security-engine/scan_cli.py` emits `risk_score`, `risk_level`, `decision`,
  `threats` (strings), and `masked_prompt`. These match the fields and types
  validated by `TrustGate-backend/src/scanner.js`; no mismatch was found.
- Local subprocess probes: benign input returned `ALLOW/LOW`; oversized input
  returned `BLOCK/CRITICAL`; empty input, a 1 ms timeout, and a missing Python
  executable all rejected rather than returning a safe-shaped result.
- `TrustGate-backend/src/server.js` maps scanner exceptions and unusable
  results to service errors. Existing backend tests contain scanner-unavailable
  cases, but the backend suite was not run for this task.
- Safe reproduction: from `TrustGate-backend`, call `scanPrompt()` with an
  empty string, set `TRUSTGATE_SCANNER_TIMEOUT_MS=1`, or set
  `TRUSTGATE_PYTHON` to a nonexistent executable; each call must reject.
- No confirmed scanner vulnerability found in this check. No backend files
  were modified.

## Model ownership and connectivity

The local branch search found no phishing or behavioral model-specific source,
artifact, checksum, benchmark, or endpoint in any locally available Git
branch. Contract declarations are not evidence of a deployed model.

| Model ID | Stage | Finding type | Artifact | Version | Checksum | Benchmark | Endpoint | Status | Owner / required next step |
|---|---|---|---|---|---|---|---|---|---|
| `phishing` | input, retrieval, output, document | `PHISHING` | Not found in local refs | Unknown | Unknown | Unknown | Unknown | BLOCKED | Ownership conflicts: task prompt assigns Member 02; Member 01's test report says Member 03. Confirm owner and provide versioned Contract 1.0 service details. |
| `behavioral` | behavior | `BEHAVIORAL_ANOMALY` | Not found in local refs | Unknown | Unknown | Unknown | Unknown | BLOCKED | Same ownership conflict as phishing. Provide feature-input contract, versioned service, evidence and startup/failure behavior. |
| `dlp` | input, retrieval, output, document | `SENSITIVE_DATA` | No Contract 1.0 service artifact located | Unknown | Unknown | Unknown | Legacy route only, incompatible shape per handover | BLOCKED | Member 04: provide an approved Contract 1.0 endpoint or reviewed bridge, preserving required Unicode spans. |
| `document_rag` | retrieval, document | `DOCUMENT_INJECTION`, `RAG_POISONING` | No Contract 1.0 service artifact located | Unknown | Unknown | Unknown | Unknown | BLOCKED | Member 04: provide the approved versioned service/bridge and supported stages. |
| `injection_jailbreak` | input, retrieval, output | `PROMPT_INJECTION`, `JAILBREAK` | Member 01 V4 artifacts exist locally | `member01-tfidf-v4` per model card | See tracked manifest; not independently reverified in this phase | V4 benchmark is documented; not rerun here | Contract adapter not configured for production | PARTIAL | Member 01: confirm release digest, endpoint, startup instructions, review semantics and service ownership. |

The Member 01 acceptance report separately records eight blocked release gates
and six not-tested gates. Its older acceptance results are evidence for that
test run only and do not establish current deployment readiness.
