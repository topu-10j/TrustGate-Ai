# Member 03 security roadmap

Current checkpoint baseline is f4600d7159f48b7cc847c9fd41b203506dc09b1a. Earlier evidence is carried forward with its original scope. [Recovery report](./member03-recovery-report.md) ? [Current task assessment](./MEMBER03_REMAINING_TASKS_REPORT.md)

| # | Member 03 task | Status | Evidence or remaining work |
|---:|---|---|---|
| 1 | Preserve the integration baseline | COMPLETE | The clean checkpoint verified HEAD, the target branch and the approved baseline branch at f4600d7159f48b7cc847c9fd41b203506dc09b1a. |
| 2 | Record the Python suite baseline | COMPLETE | Member 03 recorded 143 passes and seven model-load failures. Recovery reproduced the failure pattern and ran focused tests. |
| 3 | Review model request and response contracts | COMPLETE | Reviewed both Contract 1.0 schemas and passed 14 shared checks. |
| 4 | Verify Python CLI fields against the Node consumer | COMPLETE | Real subprocess results passed the backend's field and decision checks. |
| 5 | Reject invalid scanner input | COMPLETE | Empty input rejected in the subprocess probe. |
| 6 | Fail closed on oversized scanner input | COMPLETE | Oversized input returned `BLOCK/CRITICAL` with an empty masked prompt. |
| 7 | Verify scanner timeout handling | COMPLETE | A 1 ms deadline rejected the scan. |
| 8 | Verify scanner executable failure | COMPLETE | A missing Python executable rejected the scan. |
| 9 | Isolate model credentials from the scanner subprocess | COMPLETE | Reviewed the existing OS/runtime environment allowlist. |
| 10 | Require explicit opt-in for legacy model analysis | COMPLETE | Legacy adapter and its entry points were excluded entirely. |
| 11 | Verify the scanner does not invoke legacy analysis by default | COMPLETE | Reviewed the deterministic CLI call path and ran it through Node. |
| 12 | Supply a compatible Phishing service and evidence | COMPLETE | The final disposable stack passed pinned private HTTPS inference, credential rejection, and advisory outage and recovery. |
| 13 | Supply a compatible Behavioral service and evidence | COMPLETE | The final disposable stack passed private HTTPS inference and a live backend-derived Behavioral stage. |
| 14 | Supply a compatible mandatory DLP service | COMPLETE | Member 04 service passed the approved staging Contract 1.0, Unicode-span and mandatory-outage checks. |
| 15 | Supply a compatible Document/RAG service | COMPLETE | Member 04 service passed the approved staging Contract 1.0 checks. |
| 16 | Verify the V4 release digest and live endpoint | COMPLETE | Matched the approved deployment pin and passed local HTTP inference. Private staging inference was previously verified. Production remains covered by task 34. |
| 17 | Detect common direct instruction overrides | COMPLETE | Recovered rules and scanner regressions passed. |
| 18 | Preserve Bengali detection rules | COMPLETE | Bengali direct instructions and educational fixtures passed. |
| 19 | Normalize fullwidth and invisible-format input | COMPLETE | Normalization tests and the real CLI fullwidth probe passed. |
| 20 | Detect selected spaced and leetspeak phrases | PARTIAL | Selected recovery fixtures passed. Hostile whitespace and leetspeak coverage remains outside the frozen data-handling cohort. |
| 21 | Detect selected Base64-encoded UTF-8 threats | PARTIAL | Selected recovery fixtures passed. Encoded threat coverage was not re-evaluated. |
| 22 | Preserve benign educational and security discussion tests | COMPLETE | Focused regressions and development corpus passed. |
| 23 | Keep risk thresholds unchanged | COMPLETE | Shared scoring and backend policy files are unchanged. Existing Node consistency checks passed. |
| 24 | Mask selected password and passphrase fields | PARTIAL | Contextual masking and placeholder cases pass. Coverage is limited to supported fields and boundaries. |
| 25 | Mask selected API-key and token formats | PARTIAL | Prefixed and labelled fixtures pass. Provider-specific and unlabelled formats remain limited. |
| 26 | Mask supported private-key blocks | PARTIAL | Existing supported-block regressions pass. |
| 27 | Mask supported email and Bangladesh phone formats | PARTIAL | The holdout masked 25 of 25 synthetic emails. None of 25 reserved North American phone strings was masked. Earlier evidence covers Bangladesh formats. |
| 28 | Mask contextual Bangladesh NID values | PARTIAL | Labelled 10-, 13- and 17-digit cases pass. |
| 29 | Mask labelled card, IBAN and account values | PARTIAL | Previously tested labelled formats have regression evidence. None of the 25 unlabelled synthetic card values was masked in the frozen holdout. |
| 30 | Measure the scanner on a labelled synthetic corpus | COMPLETE | 46 development cases, 32 true positives and 14 true negatives. Independent evaluation remains task 31. |
| 31 | Evaluate on an independent holdout | PARTIAL | Ran 200 frozen synthetic cases with no measured corpus overlap. The data-handling cohort covers multilingual benign text and masking. The separate 60-case benign companion produced zero false positives. Hostile-input detection accuracy remains unmeasured. See the evaluation report. |
| 32 | Rerun the full Member 01 backend acceptance suite | PARTIAL | Earlier acceptance evidence is retained. Seven focused live PostgreSQL checks passed during this checkpoint. Full release acceptance was not repeated. |
| 33 | Validate private-network model services and credential rotation | DELEGATED | Three private model staging checks are recorded. Member 04 owns current five-model infrastructure and service-key rotation verification. |
| 34 | Perform staging browser and production HTTPS checks | PARTIAL | Earlier staging and the Member 02 Chrome run provide browser evidence. Production HTTPS and current browser acceptance remain pending. |
| 35 | Confirm the original section 19 demo checklist | BLOCKED | The exact section 19 demo checklist is still unavailable. |
| 36 | Obtain formal privacy and compliance review | NOT IMPLEMENTED | Formal acceptance requires an assigned qualified reviewer and deployment, retention and restore evidence. |

Threat Intelligence and SIEM are DELEGATED to Member 04. Local audit and incident streams are existing application capabilities. [Application verification](./APPLICATION_SECURITY_TEST_REPORT.md)

Final integration verified all five private model APIs in a disposable deployment, including verified TLS, distinct service keys, and DLP and Phishing outage recovery. Production infrastructure acceptance and rotation remain open. Threat Intelligence now has a verified standalone synthetic lookup, with external refresh and backend workflow integration outstanding. External SIEM remains blocked. [Final acceptance](../FINAL_ACCEPTANCE_TEST_REPORT.md)
