# Member 01 and Member 04 integration report

The isolated staging stack passed all 12 requested live checks after three deployment fixes. This result covers the Member 01 and Member 04 integration with the existing frontend. Full production readiness remains outside this verification.

## Approved sources

| Source | Commit |
| --- | --- |
| Member 01 backend and confirmed bug fixes | `e10db0a6f7c9205aed1517fc77ddf048aceb7b29` |
| Member 04 clean model and deployment implementation | `5054fd16dcf80ade7cf8432d028858ff30c6bc2a` |
| Integration merge on `feat/member01-member04-integration` | `f6cfc419d14c15009d540c9e19a55360ee2f5eec` |

The merge has exactly those two source commits as parents. The compromised commit `e317019` is outside both approved source histories and the integration history. The Member 01 backend and regression files were preserved, including malformed Unicode password rejection, per-window deadlines for Vault inspection, and validation of scanner score, level, and decision together. Password minimums remain four characters for the isolated demo and sixteen for production, with a 256-byte cap. Approved V4, DLP, and Document/RAG model artifacts and their checksum settings were preserved. No training was performed.

## Earlier focused verification

These counts predate the live run and cover overlapping suites.

| Earlier run | Result |
| --- | --- |
| Member 01 focused bug-fix verification across 14 files | 89 passed, 0 failed, 0 blocked |
| Member 01 and Member 04 focused integration verification | 32 backend regressions, 16 frontend tests, 9 V4 tests, and 14 Contract 1.0 checks passed |
| Other earlier integration checks | Frontend production build, local artifact digest and inference checks, disposable PostgreSQL bootstrap and tenant grants, and Compose configuration validation passed |

## Live verification

**12 passed, 0 failed, 0 blocked in the final live run.**

| # | Check | Observed result |
| --- | --- | --- |
| 1 | Fresh Docker builds | Backend, frontend, and model images built with the project lockfiles and dependency pins. |
| 2 | Isolated container startup | All eight Compose services started using a disposable database, networks, certificates, and credentials. |
| 3 | Contract 1.0 inference | DLP and Document/RAG returned valid responses. DLP also returned the expected Unicode span. Advisory V4 loaded its pinned artifact and passed live inference. |
| 4 | Private model HTTPS | The live clients accepted the expected certificates and rejected an incorrect CA and hostname. |
| 5 | Per-service API keys | Missing keys and a different service's key returned HTTP 401. |
| 6 | Mandatory model outage | Stopping DLP caused an authenticated scan to fail closed with HTTP 503 and `MODEL_INSPECTION_UNAVAILABLE`. |
| 7 | Authenticated model health | The backend reported all three configured models ready during normal operation and DLP unavailable during the outage. |
| 8 | PostgreSQL TLS | The runtime connected with `verify-full` and rejected an incorrect CA and hostname. |
| 9 | ClamAV | The updater downloaded and validated daily, main, and bytecode signatures. The worker loaded the updated definitions. |
| 10 | Automatic Vault processing | A synthetic DOCX stayed pending during the DLP outage. After recovery, the worker completed antivirus scanning, extraction, and mandatory inspection and marked it clean. |
| 11 | Browser connectivity | An isolated headless Chrome profile signed in through the existing frontend and reached the authenticated backend. |
| 12 | Image contents | The final audit covered three generated images and 41 distinct layers. It found no disposable credential markers, private keys, or excluded application paths. |

The disposable containers, networks, volumes, and fixture credentials were removed after testing. Existing databases were untouched.

## Defects fixed during live verification

1. **PostgreSQL TLS key on a Windows bind mount.** The database could not read the mounted private key. Startup now copies the certificate and key from a read-only mount to memory-backed storage and gives the key PostgreSQL ownership and mode `0600`. The live `verify-full` checks passed after the fix.
2. **V4 checkout line endings.** Git line-ending conversion changed the exported model bytes, and the service correctly rejected the digest mismatch. Git attributes now preserve LF for the V4 model and checksum file. A forced Windows-style checkout preserved their bytes, and the rebuilt service loaded the approved artifact.
3. **Docker build-context exclusions.** An overly broad allowlist admitted a backend environment example into the initial image. The build contexts and Dockerfile copy rules now admit only the inputs needed for each build. The final audit used disposable credential markers in all three build contexts.

## Remaining team dependencies

- **Member 02 frontend integration.** The live browser check used the existing frontend baseline. Member 02's frontend changes are pending integration and verification of MFA, tenant switching, paginated chat history, versioned scopes, and error states against the [frontend handover](MEMBER02_BACKEND_HANDOVER.md).
- **Member 03 hosted models.** Trusted Contract 1.0 Phishing and Behavioral services remain external and unconfigured. This staging result verified the two mandatory models and advisory V4. Member 03 must supply those external services for a full five-model deployment. See the [release checklist](MEMBER01_RELEASE_CHECKLIST.md).

Staging setup and credential handling are documented in the [staging runbook](../deploy/STAGING.md).
