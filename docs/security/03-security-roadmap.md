# Security Roadmap — 36 Tasks

Statuses describe evidence available in this repository and current task.
They do not imply staging or production readiness.

| # | Task | Status |
|---:|---|---|
| 1 | Preserve current integration baseline without switching branches | COMPLETE |
| 2 | Record Python suite baseline | COMPLETE |
| 3 | Review shared model request/response contracts | COMPLETE |
| 4 | Verify Python CLI response fields against Node consumer | COMPLETE |
| 5 | Verify scanner rejects invalid input | COMPLETE |
| 6 | Verify scanner fails closed on oversized input | COMPLETE |
| 7 | Probe scanner timeout behavior | COMPLETE |
| 8 | Probe scanner executable failure behavior | COMPLETE |
| 9 | Keep model credentials out of scanner subprocess environment | COMPLETE |
| 10 | Require explicit legacy adapter opt-in | COMPLETE |
| 11 | Verify scanner does not call legacy adapter by default | COMPLETE |
| 12 | Supply compatible phishing service and evidence | BLOCKED |
| 13 | Supply compatible behavioral service and evidence | BLOCKED |
| 14 | Supply compatible mandatory DLP service | BLOCKED |
| 15 | Supply compatible Document/RAG service | BLOCKED |
| 16 | Independently verify V4 release digest and live endpoint | NOT TESTED |
| 17 | Detect common direct instruction overrides | COMPLETE |
| 18 | Preserve Bengali detection rules | COMPLETE |
| 19 | Normalize fullwidth and invisible-format input | COMPLETE |
| 20 | Detect selected spaced and leetspeak phrases | PARTIAL |
| 21 | Detect selected Base64-encoded UTF-8 threat text | PARTIAL |
| 22 | Preserve benign educational/security discussion tests | COMPLETE |
| 23 | Keep risk thresholds unchanged | COMPLETE |
| 24 | Mask selected password and passphrase fields | PARTIAL |
| 25 | Mask selected API-key/token formats | PARTIAL |
| 26 | Mask supported private-key blocks | PARTIAL |
| 27 | Mask supported email and Bangladesh phone formats | PARTIAL |
| 28 | Mask contextual Bangladesh NID values | PARTIAL |
| 29 | Mask labelled financial card, IBAN, and account formats | PARTIAL |
| 30 | Measure scanner on labelled synthetic corpus | COMPLETE |
| 31 | Validate evaluation on an independent holdout corpus | NOT IMPLEMENTED |
| 32 | Re-run Member 01's complete backend acceptance suite | NOT TESTED |
| 33 | Validate private-network model services and credential rotation | BLOCKED |
| 34 | Perform staging browser and production HTTPS checks | NOT TESTED |
| 35 | Confirm demo checklist from the full Member 01 requirements message | BLOCKED |
| 36 | Obtain formal privacy/compliance review and certification evidence | NOT IMPLEMENTED |

**Important:** items 20–21 and 24–29 support selected test cases only. They are
not complete coverage guarantees.
