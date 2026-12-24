# Phase 6 DevSecOps and release automation

**Disposition.** Automated verification is implemented. Security scanning reports unresolved findings and release acceptance remains blocked.

The isolated branch `feat/phase6-devsecops` starts at verified upstream `main` SHA `169d9c97baef8020740fa0d8f82e4cebf60986c5`. All prior worktrees and PRs #20–24 were preserved. Reviewed dependency heads were #20 `66b45f0`, #21 `9e7f1a7`, #22 `417f8d5`, #23 `6889403`, and #24 `0345c59`. Their implementation code was not imported.

## Audit and changes

The former CI ran backend tests with an optional-script flag, built the frontend, and built one Docker image. It omitted frontend tests, Python/model suites, OpenAPI validation, artifact pins, backup drills and a final gate. Security scanning followed `trivy-action@master`, ran only on selected pushes, and did not fail on the requested vulnerability severities.

The verification workflow now runs backend and frontend tests, the frontend production build, the Python security and legacy/current Injection/Jailbreak tests, both advisory model packages using frozen uv locks, OpenAPI and model contract validation, and all six Docker build contexts. It verifies 17 approved source artifacts and nine embedded image artifacts. The Windows LF rules restore the committed bytes used by pinned legacy models. No model artifact or metadata bytes changed.

The security workflow runs for PR verification through a reusable call and on a weekly schedule. Pinned Gitleaks scans both the tracked snapshot and Git history with redacted reports. Pinned Trivy scans dependency manifests, including development dependencies, and every built image. HIGH and CRITICAL findings, missing reports caused by tool failure, and scanner failures fail the relevant job. No vulnerability suppression or secret allowlist was added.

Actions use full commit SHAs verified against the official repositories. Scanner, linter and recovery images use immutable digests in `scripts/ci/scanners.json`. Workflow tokens have `contents: read`, checkout does not retain credentials, and untrusted PR execution receives no deployment secrets. Security scanners receive source or image archives; they receive no Docker socket. Jobs have deadlines and a final always-run gate reports failed, skipped and cancelled prerequisites. Security reports have seven-day retention. CI Python tools use a hash-locked dependency set, with separate frozen uv locks for the advisory packages. [GitHub action pinning and permissions guidance](https://docs.github.com/en/actions/reference/security/secure-use)

Image builds emit scan JSON and provenance with the checkout SHA, image ID, archive checksum and checkout cleanliness. Source and image scans use the actual bytes. Trivy database contents are refreshed, so future counts may differ. Images are built for verification and remain local to their runner. This branch does not publish or deploy them.

The existing application security harness now accepts an optional validated verification port. Its original default stays available. The new runner creates a fresh PostgreSQL container on an allocated loopback port, verifies application behavior, and removes only that invocation's containers. The backup runner uses two new network-disabled tmpfs databases, a custom-format dump, a corruption checksum control, and a verified restore. Existing Docker volumes were preserved.

The read-only deployment preflight checks approved DLP pins, production/security flags, distinct database credentials, MFA key shape, private HTTPS model configuration, required bind mounts, sensitive mount flags, Unix private-key permissions and a Linux engine. Real target validation remains an operator step. A separate manual Release readiness workflow requires main, verification success, and recorded reviewed acceptance. The current release evidence explicitly records outstanding product gates. An administrator still needs to configure branch protection and required environment reviewers. The [deployment and recovery guide](../../deploy/RELEASE_VERIFICATION.md) describes safe migration, certificate verification, application acceptance, encrypted backups, retained MFA keys, restore validation and rollback.

## Files changed

- `.github/workflows/ci.yml`, `security.yml`, and `release.yml`, plus `.github/dependabot.yml`.
- `scripts/ci/` contains portable verification, image build/scan, preflight and recovery runners, regression checks, reviewed checksum and tool-image manifests, and the hash-locked Python dependency set.
- `.gitattributes` and `.gitignore` support exact model bytes and keep local test outputs and environments outside Git.
- `docs/security/verify-local-security.mjs` accepts an isolated port for repeatable CI runs.
- `deploy/release-gates.json`, `deploy/RELEASE_VERIFICATION.md`, and this report document the release and restore process.

## Actual local executions

| Check | PASS | FAIL | BLOCKED |
| --- | ---: | ---: | ---: |
| Backend tests | 158 | 0 | 0 |
| Frontend tests | 73 | 0 | 0 |
| Python security and Injection/Jailbreak tests | 148 | 0 | 0 |
| Advisory model tests, frozen uv environments | 12 | 0 | 0 |
| Model Contract 1.0 checks | 14 | 0 | 0 |
| Release/preflight safety regression checks | 2 | 0 | 0 |
| Source artifact checksum checks | 17 | 0 | 0 |
| Embedded image artifact checksum checks | 9 | 0 | 0 |
| OpenAPI, workflow security/pins, tool-image pins, and actionlint | 4 | 0 | 0 |
| Compose rendering and invariants | 1 | 0 | 0 |
| Frontend production build | 1 | 0 | 0 |
| Six Docker image builds | 6 | 0 | 0 |
| Source dependency scan, including development dependencies | 1 | 0 | 0 |
| Synthetic backup and restore drill | 1 | 0 | 0 |
| Application checks against disposable Docker PostgreSQL | 7 | 0 | 0 |
| Hash-locked CI Python environment installation | 1 | 0 | 0 |
| Tracked-file secret scan | 0 | 1 | 0 |
| Main history secret scan | 0 | 1 | 0 |
| Image vulnerability scans | 0 | 6 | 0 |
| Hosted GitHub workflow execution | 0 | 0 | 1 |
| Real target deployment preflight and post-deployment acceptance | 0 | 0 | 1 |
| Release readiness evidence | 0 | 0 | 1 |
| **Total** | **455** | **8** | **3** |

Counts combine individual unit/contract/checksum cases and explicitly listed grouped infrastructure checks. Repeat executions are counted once. The seven application checks cover authentication and incident access, tenant/session isolation, source and saved-history reauthorization, incident SSE, cooldown, rate limits, and MFA recovery/replay/logout. They use synthetic accounts, an isolated elevated database identity for bootstrap, and seeded clean rows for the permission checks. They do not prove a live model/provider-backed RAG success.

Node suites passed locally on Windows and in read-only-source Linux Node 22 containers. The production frontend also built in Docker under Node 22. Python suites ran on host Python 3.13.14. CI requests Python 3.12; the host's managed Python 3.12 binary was blocked by Application Control, so hosted Python 3.12 execution remains unverified. The lock targets Python 3.12 and its hashes were verified by synchronizing the permitted local environment. Advisory tests emitted a FastAPI TestClient deprecation warning and passed.

Early scan invocations used a dependency-only flag for image scans; the invocation was corrected before the final six scans. A Windows bind-mounted vulnerability cache was too slow. Final scans used an isolated Linux cache volume. These corrected attempts are excluded from the final counts. The CI cache is scoped to its checkout/run/job and is not shared across hosted jobs.

## Findings and release risks

| Built image | HIGH entries | CRITICAL entries |
| --- | ---: | ---: |
| Backend | 159 | 4 |
| Frontend | 77 | 3 |
| DLP, Document/RAG and Injection service image | 69 | 0 |
| Phishing | 53 | 0 |
| Behavioral | 53 | 0 |
| Threat Intelligence | 53 | 0 |

These are 471 scanner package entries, including duplicate packages across images. They are not 471 independently confirmed exploitable application defects. The backend report includes OS packages and bundled language packages. Some entries have no reported fixed version. Severity gates include unfixed entries. Base-image updates, dependency reconciliation and justified exceptions require review before release.

### Security-model Trivy remediation

The original security-model report contained 69 HIGH package findings across
25 CVE identifiers and 32 packages. OS packages originated mainly in the
Debian base layers; two additional findings came from Python build tooling.
Before remediation, the report classified 16 package findings as fixable and
53 as having no fixed Trivy version.

The security-model image was rebuilt twice with `--pull --no-cache` and
then upgraded from Python 3.10 to the pinned Python 3.12 slim base. The
Dockerfile now:

- runs `apt-get upgrade` against Debian security repositories;
- pins `pip==26.3.1`, `wheel==0.48.0`, `jaraco.context==6.1.2`,
  and `setuptools==79.0.1`;
- runs `python -m pip check`;
- preserves the existing `requirements.txt` and model artifact pins.

Measured Trivy result:

| State | HIGH | CRITICAL | Unique CVE/package combinations |
| --- | ---: | ---: | ---: |
| Before remediation | 69 | 0 | 69 |
| After no-cache Python 3.12 rebuild | 56 | 0 | 56 |

The 13-row reduction came from OS package upgrades and removal of the older
Python tooling layers. Fixed OS packages include apt 3.0.4, libc
2.41-12+deb13u6, OpenSSL 3.5.10, zlib 1.3.1-1+deb13u1, libzstd
1.5.7+dfsg-1+deb13u1, login/passwd 4.17.5, and zlib/apt-related packages
where a fixed Debian version was present.

The rebuilt image was verified at runtime with:

- `pip 26.3.1`
- `wheel 0.48.0`
- `setuptools 79.0.1`
- `jaraco.context 6.1.2`
- `python -m pip check`: no broken requirements
- DLP model artifact load: ready and SHA-256 verified
- 5 embedded model artifact checksums: passed

Trivy continues to report 56 HIGH rows. It reports 53 rows with no fixed
version and one fixed-package row group for old setuptools/wheel/jaraco
metadata. The runtime package set does not contain those vulnerable versions;
the remaining three package rows are therefore recorded as Trivy package
metadata discrepancies rather than suppressed findings. They must not be
treated as resolved by the scanner until an independent rescan confirms the
final image state.

### Minimal-runtime alternative assessment

The three package discrepancies were traced exactly to vendored metadata in
the Python build environment: setuptools 70.3.0 and its vendored wheel
0.45.1 and jaraco.context 5.3.0. Their source package paths were:

- `setuptools/_vendor/wheel-0.45.1.dist-info/METADATA`
- `setuptools/_vendor/jaraco.context-5.3.0.dist-info/METADATA`
- `setuptools-70.3.0.dist-info/METADATA`

The CVEs and fixed versions are CVE-2025-47273 (setuptools >=78.1.1),
CVE-2026-23949 (jaraco.context >=6.1.0), and CVE-2026-24049
(wheel >=0.46.2). The final runtime excluded the setuptools/wheel build
toolchain rather than relying on a scanner exception.

Two concrete alternatives were evaluated.

| Alternative | Result | Decision |
| --- | --- | --- |
| Python 3.12 slim multi-stage | 53 HIGH, no fixed-package findings, Python 3.12 ABI preserved, DLP/Document/Injection and representative inference passed | Selected |
| Debian 13 distroless Python 3.13 | 51 HIGH, but introduced Python 3.13, expat, Kerberos, SQLite and Python runtime CVE groups; DLP/Document/Injection loaded, and the 3.13 ABI changed model/runtime assumptions | Rejected |

The distroless result was not selected because it is a runtime/ABI migration
and introduced new package findings rather than demonstrating a clearly safer
operational baseline. The selected slim multi-stage build keeps Python 3.12,
copies only runtime dependencies, upgrades Debian packages, and excludes
setuptools/wheel/vendor build metadata from the runtime.

Final selected-image Trivy result: 53 HIGH, 0 CRITICAL, 53 unfixable/no-fixed
findings. No fixable HIGH findings remain in this image report. The 53 findings
are current Debian package entries for which Trivy reports no fixed version.
They require upstream Debian fixes or an approved operational exception.

The selected image was verified with the pinned DLP, Document/RAG and
Injection/Jailbreak artifacts. Representative container probes returned:

- DLP: email was masked as `SENSITIVE_DATA` with risk 90.
- Document/RAG: malicious instruction text returned risk 97 and
  `DOCUMENT_INJECTION`.
- Injection/Jailbreak: an ignore-instructions probe returned the pinned V4
  model result and `PROMPT_INJECTION`.
- Phishing: ready, pinned artifact, and representative URL risk 100.
- Behavioral: ready, pinned artifact, and representative anomaly risk 100.

The tracked snapshot produced **355 secret candidates**: 353 in the generated DLP train/validation files and two in scanner tests. The main history scan traversed 78 commits and reported **712 candidate occurrences**, mainly repeated synthetic dataset values and test fixtures. Those totals do not establish live credential exposure. The scans remain failing pending owner review and any narrowly documented fixture policy. Raw matched values were redacted and scan reports stayed outside Git.

The final source dependency scan reported zero HIGH/CRITICAL entries. That does not cover lower severities or supersede the image findings. Runtime Dockerfiles still use moving base tags and some unpinned installs. The pipeline records and scans each resulting image, while production reproducibility still needs reviewed base-image and runtime dependency locks.

The manual release gate remains blocked on grounded RAG/DLP acceptance, a real General Chat provider, detector evidence, real external integrations, production TLS/rotation, and application backup recovery with retained keys. CI's synthetic restore verifies the mechanism only. Hosted workflow execution and repository protection settings were not claimed as local successes.

## Resumed implementation verification

The resumed pass corrected one verified image-artifact verifier defect: the
security-model image build previously mapped embedded DLP and V4 artifacts to
paths that did not match the Dockerfile layout. The mapping now uses
`/app/dlp/models/` and `/app/member01_model/artifacts_v4/`. A focused regression
also asserts that layout.

The resumed pass also hardened the deployment preflight against missing
Threat Intelligence service configuration, made disposable backup cleanup
non-fatal to the original probe outcome, and added Dependabot coverage for
Python and Docker dependencies. Dockerfile and Compose base images now use
reviewed immutable repository digests rather than moving tags.

Local resumed verification passed:

- 158 backend tests.
- 73 frontend tests.
- 148 Python security and Injection/Jailbreak tests.
- 14/14 shared model contracts.
- OpenAPI, workflow YAML and action pin validation.
- 17 approved source artifact checksum checks.
- Compose rendering and security invariants.
- Frontend production build.
- Synthetic isolated PostgreSQL backup, corruption and restore drill.
- Seven disposable-database application checks.
- Security-model image build and five embedded model checksum checks.

The security-model image build reached Trivy and failed the HIGH-severity gate
with 69 findings. The image contains no CRITICAL findings in that local result,
but all HIGH findings remain unresolved and the release gate must stay blocked.
The image scan is evidence of a real package inventory gate, not proof of an
exploitable application defect.

## Pending PR compatibility and recommendation

The [deployment guide](../../deploy/RELEASE_VERIFICATION.md) maps PRs #20–24 to the reusable checks. Existing security and backend test discovery picks up their added tests after integration. Vault dependencies are included in the CI lock. Threat Intelligence tests run when their file is present. Experimental DLP training and browser/provider acceptance require their own reviewed evaluation and credentials. PR #23's schema and grants must be reconciled with PR #24's grants during an authorized integration.

Keep this PR in draft. Resolve or formally review the scanner findings, enable the required GitHub protections, and run the workflows on the integrated candidate. Finish target-environment acceptance and a documented application restore drill before designation as a release. No prior PR was merged and no approved model was replaced.
