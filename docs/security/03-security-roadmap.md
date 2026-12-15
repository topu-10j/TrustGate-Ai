# Member 03 security roadmap

Statuses reflect the recovery checkpoint based on `805b7b29b2ea7581bbc2cd30442acec79bb3966f`. Prior staging evidence is identified separately from checks run during recovery. [Recovery report](./member03-recovery-report.md)

| # | Member 03 task | Status | Evidence or remaining work |
|---:|---|---|---|
| 1 | Preserve the integration baseline | Complete | The recovery branch remains at the approved commit with a working-tree patch. |
| 2 | Record the Python suite baseline | Complete | Member 03 recorded 143 passes and seven model-load failures. Recovery reproduced the failure pattern and ran focused tests. |
| 3 | Review model request and response contracts | Complete | Reviewed both Contract 1.0 schemas and passed 14 shared checks. |
| 4 | Verify Python CLI fields against the Node consumer | Complete | Real subprocess results passed the backend's field and decision checks. |
| 5 | Reject invalid scanner input | Complete | Empty input rejected in the subprocess probe. |
| 6 | Fail closed on oversized scanner input | Complete | Oversized input returned `BLOCK/CRITICAL` with an empty masked prompt. |
| 7 | Verify scanner timeout handling | Complete | A 1 ms deadline rejected the scan. |
| 8 | Verify scanner executable failure | Complete | A missing Python executable rejected the scan. |
| 9 | Isolate model credentials from the scanner subprocess | Complete | Reviewed the existing OS/runtime environment allowlist. |
| 10 | Require explicit opt-in for legacy model analysis | Complete | Legacy adapter and its entry points were excluded entirely. |
| 11 | Verify the scanner does not invoke legacy analysis by default | Complete | Reviewed the deterministic CLI call path and ran it through Node. |
| 12 | Supply a compatible Phishing service and evidence | Partial | Source, artifacts and local API evidence exist. Approve a release pin and verify deployment end to end. |
| 13 | Supply a compatible Behavioral service and evidence | Partial | Source, artifacts and local API evidence exist. Validate private deployment and the backend's live feature handoff. |
| 14 | Supply a compatible mandatory DLP service | Complete | Member 04 service passed the approved staging Contract 1.0, Unicode-span and mandatory-outage checks. |
| 15 | Supply a compatible Document/RAG service | Complete | Member 04 service passed the approved staging Contract 1.0 checks. |
| 16 | Verify the V4 release digest and live endpoint | Complete | Matched the approved deployment pin and passed local HTTP inference. Private staging inference was previously verified. Production remains covered by task 34. |
| 17 | Detect common direct instruction overrides | Complete | Recovered rules and scanner regressions passed. |
| 18 | Preserve Bengali detection rules | Complete | Bengali direct instructions and educational fixtures passed. |
| 19 | Normalize fullwidth and invisible-format input | Complete | Normalization tests and the real CLI fullwidth probe passed. |
| 20 | Detect selected spaced and leetspeak phrases | Partial | Selected fixtures pass. Broader coverage needs an independent holdout. |
| 21 | Detect selected Base64-encoded UTF-8 threats | Partial | Selected bounded tokens pass. Broader encoding coverage remains open. |
| 22 | Preserve benign educational and security discussion tests | Complete | Focused regressions and development corpus passed. |
| 23 | Keep risk thresholds unchanged | Complete | Shared scoring and backend policy files are unchanged. Existing Node consistency checks passed. |
| 24 | Mask selected password and passphrase fields | Partial | Contextual masking and placeholder cases pass. Coverage is limited to supported fields and boundaries. |
| 25 | Mask selected API-key and token formats | Partial | Prefixed and labelled fixtures pass. Provider-specific and unlabelled formats remain limited. |
| 26 | Mask supported private-key blocks | Partial | Existing supported-block regressions pass. |
| 27 | Mask supported email and Bangladesh phone formats | Partial | Selected email, Markdown and phone regressions pass. |
| 28 | Mask contextual Bangladesh NID values | Partial | Labelled 10-, 13- and 17-digit cases pass. |
| 29 | Mask labelled card, IBAN and account values | Partial | Selected labelled formats pass. The regexes do not establish financial identifier validity. |
| 30 | Measure the scanner on a labelled synthetic corpus | Complete | 46 development cases, 32 true positives and 14 true negatives. Independent evaluation remains task 31. |
| 31 | Evaluate on an independent holdout | Not implemented | Obtain separately authored, frozen cases and score them with the recovered evaluator. |
| 32 | Rerun the full Member 01 backend acceptance suite | Not tested | Recovery ran five focused files with 28 passes. Full acceptance requires a separate run. |
| 33 | Validate private-network model services and credential rotation | Partial | Staging TLS, per-service authentication and readiness passed for the three configured services. Verify rotation and the two remaining integrations. |
| 34 | Perform staging browser and production HTTPS checks | Partial | The approved isolated staging browser sign-in passed. Production HTTPS and browser checks remain unverified. |
| 35 | Confirm the original section 19 demo checklist | Blocked | Obtain the full Member 01 requirements message or the exact checklist from its owner. |
| 36 | Obtain formal privacy and compliance review | Not implemented | Assign a qualified reviewer and gather deployment, retention and restore evidence. |

The additional pending handover items are Threat Intelligence (Not implemented) and SIEM integration (Partial). Existing audit and incident streams provide a starting point for SIEM export. [Pending work inventory](./member03-recovery-report.md#additional-items-from-the-member-03-handover)
