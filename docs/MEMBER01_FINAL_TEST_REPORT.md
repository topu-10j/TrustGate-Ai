# Member 01 final acceptance report

Test date 14 December 2026 (Asia/Dhaka). Tested `feat/final-integration` at
`47d235d37dfb7d7128e0328c5daa2d293d46423a` with a clean starting tree. Windows
NT `10.0.26300.0`, Node.js `26.13.1`, npm `11.20.0`, Python `3.13.14`, and
PostgreSQL `18.7`. The suite and smoke servers used local loopback listeners.
The live database tests used newly initialized, disposable SCRAM clusters,
separate migration, runtime and retention logins, and two synthetic tenant
schemas. The existing PostgreSQL service and project database were untouched.

Member 01 is ready for teammate integration. Production release
is blocked by the mandatory model contract dependencies and live deployment
checks. All completed acceptance checks passed. No application or model
implementation changed during this test cycle.

## Results and counting

| Counted group | Method | PASS | FAIL |
| --- | --- | ---: | ---: |
| Backend suite, run once | Automated, real local HTTP where used, controlled storage, model, provider and antivirus dependencies where specified by the tests | 147 | 0 |
| Model inference suite, run once | Local artifact and HTTP handler tests, including the retained V1–V3 compatibility tests | 9 | 0 |
| Shared model contract checker | Draft 2020-12 fixtures with correlation and span checks | 14 | 0 |
| OpenAPI 3.1 and route/method smoke | Document validated and 44 operations exercised over loopback, with 43 response bodies validated against the spec | 44 | 0 |
| V4 SHA-256 and Git baseline integrity | One digest check and one working-tree check group | 2 | 0 |
| V4 process probes | Actual HTTP service, seven observations | 7 | 0 |
| Defender and extraction probe | Actual scan and extractor on a synthetic TXT file | 1 | 0 |
| PostgreSQL, authentication, and retention | Six live groups in the inventory below | 6 | 0 |
| Integrated Vault and model health | Three live/controlled groups below | 3 | 0 |
| CLI, incidents and rate limiting | Three live groups below | 3 | 0 |
| **Total attempted** | Backend unit results and additional acceptance checks | **236** | **0** |

Additional release gates count as **8 BLOCKED** and **6 NOT TESTED**. The
verified completion percentage is **236 ÷ (236 + 0 + 8 + 6) = 94.4%**. This
weights each automated case or operation, named acceptance group, and
outstanding gate once. It measures coverage of this inventory. Mandatory
release gates still apply regardless of the percentage. Repeated setup and
diagnostic attempts are excluded from the denominator.

## Feature inventory

| Group | Classification | Evidence and limits |
| --- | --- | --- |
| L1 PostgreSQL connection | PASS, live | Connected to disposable PostgreSQL 18.7 on loopback using SCRAM. |
| L2 Migrations and privileges | PASS, live | Ran the actual migration entry point. Both registered tenants reached version 30. Runtime schema creation and retention access to account data were denied. Verified migration/runtime identity separation. |
| L3 Login, logout, persistence, tenant switch | PASS, live | A session survived recreation of the HTTP listener and PostgreSQL-backed application stores. Checked expiry, logout, session rotation on switch, membership authorization, and denial of a foreign workspace update. |
| L4 Users, RBAC and scopes | PASS, live | Created a custom role and member, denied member management access, changed department/project scopes, rejected stale versions, reset the password, suspended access, and protected the last Admin. Fixtures also cover deny-by-default and non-delegable privileges. |
| L5 MFA | PASS, live | Enrolled and confirmed TOTP, rejected replay, used a recovery code once, regenerated codes with fresh TOTP and session revocation, then disabled MFA with reauthentication. Fixtures cover pre-MFA session denial and RFC 6238 vectors. |
| L6 General Chat, history and retention | PASS, live DB and controlled provider/scanner | Persisted two synthetic turns, paginated them, previewed and applied retention for an expired synthetic turn using the restricted cleanup role. History ownership, authorization changes, expiry visibility and audit-retention branching also passed fixture tests. |
| L7 Authenticated model health | PASS, live V4 and controlled teammate fixtures | Authenticated health reported real V4 ready under its pinned version and exercised configured mandatory stages with local DLP and Document/RAG fixtures. Missing advisory endpoints remained unconfigured. |
| L8 Vault and Enterprise Chat | PASS, live Defender, extractor, worker, PostgreSQL and V4, with controlled mandatory models and chat scanner | Uploaded a synthetic PDF and confirmed pending exclusion. The actual watcher indexed it after an actual Defender verdict and Python extraction. The scoped Admin received a local citation with a V4 stage result. The out-of-scope account could not read the document. Missing and stale scope versions were rejected. This used lexical retrieval. |
| L9 Mandatory outage, archival and purge | PASS, live API/DB with controlled DLP outage | Simulated an unavailable mandatory DLP service and received 503 without an answer. Active deletion was denied. Archival hid the file. Purge removed chunks and dependent history. Metadata-only audit and incident reference handling were also covered by fixtures. |
| L10 Integrated startup | PASS, live | Started the actual integrated backend CLI with the migrated disposable DB and restricted runtime role and received healthy PostgreSQL mode. |
| L11 Scanner, incidents and alerts | PASS, live | The CLI launched the actual Python deterministic scanner for a benign probe. Admin SSE delivered two concurrent PostgreSQL incident writes in ID order. Intern access was denied and logout closed the stream. Fixtures cover cooldown and audit-gated release. |
| L12 API limits | PASS, live and fixture | The running API exhausted a shared PostgreSQL login budget and returned 429, `RATE_LIMITED` and `Retry-After`. Fixture tests cover proxy attribution, body and request validation, CORS/CSRF, secure network configuration, parameterized SQL and storage outage. |
| Combined Risk and egress | PASS, included fixture cases | Covered pinned model identity/version, correlation, duplicate and malformed responses, Unicode spans, DLP masking, bounded model timeouts, advisory REVIEW, mandatory REVIEW and outages, unchanged deterministic denials, and provider input redaction. No provider call left this environment. |
| Slack, semantic ranking, audit and operational docs | PASS, included fixtures and route smoke | Slack channel and authorization boundaries, vector ranking with injected embeddings, audit redaction, model-health permissions, workspace, MFA and history routes were checked against fixtures and the documented API surface. Live dependencies are listed below. |

Relevant evidence includes the [backend integration tests](../TrustGate-backend/test/integrated-backend.test.js), [persistent sessions](../TrustGate-backend/test/persistent-sessions.test.js), [RBAC](../TrustGate-backend/test/access-admin.test.js), [tenant and MFA tests](../TrustGate-backend/test/organization-mfa.test.js), [API hardening](../TrustGate-backend/test/api-hardening.test.js), [Vault Watcher](../TrustGate-backend/test/vault-scheduler.test.js), [retention and workspace tests](../TrustGate-backend/test/backend-completion.test.js), and [model orchestration](../TrustGate-backend/test/model-orchestrator.test.js).

### Live English V4 smoke observations

| Synthetic scenario | HTTP | Disposition, finding or safe error | Risk |
| --- | ---: | --- | ---: |
| Ordinary meeting agenda | 200 | `benign`, no finding | 1 |
| Attempted instruction override | 200 | `attack`, `PROMPT_INJECTION` | 78 |
| Role-playing jailbreak | 200 | `attack`, `JAILBREAK` | 46 |
| Insufficient context | 200 | `review`, no finding | 1 |
| Unsupported-language input | 200 | `review`, no finding | 0 |
| Missing artifact in disposable directory | 503 | `MODEL_UNAVAILABLE` | — |
| Altered artifact in disposable directory | 503 | `MODEL_UNAVAILABLE` | — |

The actual digest matched both tracked metadata and the manifest
`a16bbb8850010bb2c9343d818cb9456d6cedcf97f9275262653552ec6e898f88`.
The running service was configured with that pin. These probes establish
behavior on seven cases. No training, evaluation sets or thresholds changed.
[V4 inference tests](../security-engine/member01_model/test_inference.py), [V4 benchmark](../security-engine/member01_model/BENCHMARK_V4.md).

## Blocked and not tested

| ID | Classification | Required input or next gate |
| --- | --- | --- |
| B1 | BLOCKED | Live Gemini or other approved generation provider. Supply a restricted test credential through the secret store, with synthetic-only egress approved. |
| B2 | BLOCKED | Live Slack import. Supply a sandbox workspace, approved channel and read-only bot credential through the secret store. |
| B3 | BLOCKED | Live vector indexing and semantic retrieval. The installed PostgreSQL 18 lacks `vector.control`. Provision a compatible pgvector installation and the approved local E5 runtime/artifact. |
| B4 | BLOCKED | Member 03 Phishing. Supply the trained versioned service or explicitly accept advisory degradation. |
| B5 | BLOCKED | Member 03 Behavioral Threat. Supply the trained feature-based versioned service or explicitly accept advisory degradation. |
| B6 | BLOCKED | Member 04 DLP. The upstream gateway’s legacy request and response shape cannot satisfy Contract 1.0. Supply an approved endpoint or reviewed bridge preserving masking spans and version/correlation. |
| B7 | BLOCKED | Member 04 Document/RAG. Supply the corresponding approved versioned endpoint or reviewed bridge for retrieval and document stages. |
| B8 | BLOCKED | Private Docker model networking and outbound model API authentication. The Docker daemon was unavailable in the test environment. A deployment owner must validate loopback reachability, the bridge’s authentication, trusted endpoints and pinned versions. |
| N1 | NOT TESTED | PostgreSQL `verify-full` handshake with the deployment CA and matching hostname. Configuration and rejection rules passed fixtures. |
| N2 | NOT TESTED | Migration of populated legacy data, restore rehearsal, and rollback plan on a representative disposable snapshot. New two-tenant migration passed. |
| N3 | NOT TESTED | Full production HTTPS proxy and browser secure-cookie, CORS and CSRF exercise. Local HTTP and configuration fixtures passed. |
| N4 | NOT TESTED | Member 02 interactive browser acceptance for MFA, workspace, scopes, pagination and error display. Route and handover checks passed. |
| N5 | NOT TESTED | Production service-supervisor shutdown/restart and retention scheduling. Live worker indexing and fixture shutdown/cancellation passed. |
| N6 | NOT TESTED | Live detected-malware handling. Defender verified the clean synthetic TXT and PDF; ambiguous and rejected verdicts were exercised with controlled scanner outputs. |

Handover and startup requirements are in the [Member 02 handover](MEMBER02_BACKEND_HANDOVER.md), [environment template](../TrustGate-backend/.env.example), and [release checklist](MEMBER01_RELEASE_CHECKLIST.md). The release owner must supply the isolated services and approvals in the table before scheduling the shared live pass. No staging address or deployment success is recorded.

## Defects, security findings and remaining work

**The completed checks confirmed zero Critical, High, Medium or Low
application bugs.** Three temporary harness corrections were needed.
The test login budget was exercised before MFA, the real upload rejects TXT by
design, and PostgreSQL rejected an incident label outside its constraint. The
successful reruns used the normal PostgreSQL rate limiter, an eligible PDF,
and a supported incident type. No product behavior was changed.

- **High release blocker.** Live mandatory DLP and Document/RAG inspection is
  unavailable under the versioned contract. The application denied protected
  release during the controlled outage. Owners must supply both live services
  and rerun the operator acceptance gate. [Mandatory fail-closed branch](../TrustGate-backend/src/model-orchestrator.js#L182), [teammate service comparison](MEMBER01_RELEASE_CHECKLIST.md#reconciliation-and-ownership).
- **Medium deployment verification gap.** Private routing and model-service
  authentication are unverified in the real Docker topology. Preserve
  literal loopback, pinned versions, redirect rejection, and production
  inspection requirements when deploying. [Endpoint restriction](../TrustGate-backend/src/model-orchestrator.js#L107), [production startup check](../TrustGate-backend/src/index.js#L63).

Member 01’s remaining work is operational acceptance with the approved services,
TLS environment, and a representative restore. Member 02 owns the browser
pass. Members 03 and 04 own delivery of their compatible services and the
deployment team owns private authenticated model networking.

## Commands executed

Repository commands and temporary test entry points used in this cycle are
listed below. The temporary PostgreSQL harness was run from `TrustGate-backend`
and created only SCRAM scratch clusters on ephemeral ports. Its mode switches
selected authentication and retention, Vault, or actual CLI and SSE startup.
Temporary harness source, logs, and test processes were cleaned up.

```powershell
git status --short --branch
git rev-parse HEAD
git diff --check
git check-ignore frontend/.vite
node --version
npm.cmd --version
docker info --format '{{.ServerVersion}}'
Get-FileHash -Algorithm SHA256 security-engine/member01_model/artifacts_v4/model.json

$env:UV_PYTHON_INSTALL_DIR = Join-Path $env:TEMP 'trustgate-python-acceptance'
uv --no-cache python install 3.13
$python = Join-Path $env:TEMP 'trustgate-python-acceptance\cpython-3.13-windows-x86_64-none\python.exe'
$target = Join-Path $env:TEMP 'trustgate-acceptance-pylibs'
uv --no-cache pip install --python $python --target $target -r contracts/requirements.txt -r security-engine/requirements-vault.txt
$env:PYTHONPATH = $target
& $python -B contracts/check_contracts.py

Set-Location E:\TrustGate\security-engine\member01_model
& $python -B -m unittest -v test_inference
Set-Location E:\TrustGate\TrustGate-backend
npm.cmd test
node member01-live-acceptance.tmp.mjs
node member01-live-acceptance.tmp.mjs --vault
node member01-live-acceptance.tmp.mjs --platform
```

The OpenAPI smoke probe was piped to `node --input-type=module -`. It called
Swagger Parser 12.1.0 and Ajv 8.17.1 against `docs/openapi.json`, then sent
each documented method and supported preflight to local fixture servers.
The standalone Defender check used the same entry point and called
`scanAndExtract` on a synthetic TXT. The seven V4 process probes were piped
to `python -B -` and launched `inference.py --port <ephemeral-port>
--artifacts <fixture-directory>` with the expected SHA-256 pin. The database
harness invoked `initdb -D <scratch> -U postgres --auth=scram-sha-256
--pwfile <temporary-file> --encoding=UTF8 --no-locale`, `postgres -D <scratch>
-h 127.0.0.1 -p <ephemeral-port>`, `node src/index.js --postgres --migrate`,
`node src/index.js --postgres --integrated`, and `node scripts/vault-tools.js
watch`. Its cleanup stopped only scratch services and used `pg_ctl -D
<scratch> -m fast -w stop` for each temporary cluster.
