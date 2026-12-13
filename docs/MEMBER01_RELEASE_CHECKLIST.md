# Member 01 integration candidate and live release checklist

The previous integration candidate was on `feat/final-integration`. The fetch on
14 December 2026 updated `origin/main` to `3a34db3`. The candidate uses
selective reconciliation because the branches have separate backend and
gateway histories. The local `main` branch and teammate code are untouched.

## Reconciliation and ownership

| Owner | Compatible work and release dependency |
| --- | --- |
| Member 01 | Integrated PostgreSQL sessions, MFA, dynamic RBAC, tenant routing, Vault, RAG, history, retention, and Combined AI remain on the candidate. The main-branch 20-second scanner budget is available as a bounded opt-in for cold starts. The existing 3.5-second default and subprocess environment allowlist are preserved. Release-mode integrated API and Vault scan/watch require Combined AI, and health checks now exercise all applicable stages. |
| Member 02 | `origin/feat/member02-frontend-backend-integration` at `8a70d0a` adds compatible credentialed history calls using `?mode=` and a post-chat refresh fix. Those frontend changes remain on the teammate branch for its integration. Verify MFA, tenant switching, paginated history, versioned scopes, and failure displays against the [handover](MEMBER02_BACKEND_HANDOVER.md). |
| Member 03 | `origin/security/member3` at `768a5c3` documents hosted gateway integration. Its scanner fallback uses legacy text-only endpoints, including rule stand-ins. Keep the hardened deterministic scanner and versioned orchestration. Member 03 needs to supply trusted Contract 1.0 Phishing (text stages) and Behavioral Threat (server feature input) services or explicitly accept advisory degradation. |
| Member 04 | `origin/main` at `3a34db3` contains trained DLP and Document/RAG artifacts and an authenticated FastAPI gateway. Its `/predict/dlp` and `/predict/document` routes accept `{text}` and return legacy shapes without request correlation, identity and pinned model versions. Its process readiness endpoint is useful to that gateway but cannot establish contract compatibility. Supply native Contract 1.0 endpoints or a separately reviewed trusted local bridge with pinned artifacts, typed spans/findings, stage propagation, and safe error handling. The legacy combined endpoint cannot enforce the same contract or serve as a fallback. |

Upstream `docker-compose.staging.yml` is deployment input for Member 04.
The candidate does not use it for integrated startup. Agree on a shared
private network for the API, Vault workers and approved Contract 1.0 model
endpoints. The current networking candidate supports literal loopback and
private HTTPS with exact RFC1918 IPv4 pins, hostname verification, and
per-service authentication. Configure identical endpoints and credential
sources for API and worker processes. Keep model inference ports unpublished
and authorize the services to process the relevant tenant data. Use the
[Member 04 networking handover](MEMBER04_MODEL_NETWORKING_HANDOVER.md).

## Deployment order and commands

1. Provision Node.js 22 or later, Python 3.11 or later, PostgreSQL and a real
   Windows Defender or ClamAV scanner. Install the Vault extraction packages
   with `python -m pip install -r security-engine/requirements-vault.txt` from
   the repository root. Set `TRUSTGATE_PYTHON` to the chosen Python executable
   in the API and worker environments. For Semantic RAG, install pgvector
   before migration, install `security-engine/requirements-embeddings.txt`,
   stage the approved E5 artifact locally, and set `TRUSTGATE_VECTOR_RAG=1`
   in both environments. Lexical retrieval can be verified independently.
2. Load the [environment template](../TrustGate-backend/.env.example) through
   protected per-process configuration. Set the PostgreSQL host, port and
   database, distinct migration/runtime/retention identities, MFA key, and
   shared rate-limit key. For production use `NODE_ENV=production`,
   `PGSSLMODE=verify-full`, the correct CA, exact HTTPS browser origins and
   allowed hosts, secure cookies, and only the configured trusted proxies.
   Keep cloud Vault egress empty unless the relevant organizations and
   provider have been approved. Inject secrets outside CLI arguments.
3. Back up the target, verify restore procedures, and stop the API, Vault
   workers and retention cleanup before applying **schema version 30** to
   the default and registered tenant schemas. Use setup only for a fresh
   database, then migrate. Apply the documented [runtime grants](../TrustGate-backend/README.md#postgresql-migration-and-runtime-roles)
   and the [dedicated retention grants](data-retention.md#scheduled-job).

   ```powershell
   Set-Location E:\TrustGate\TrustGate-backend
   npm.cmd ci
   # Fresh database only
   # npm.cmd run postgres:setup
   npm.cmd run postgres:migrate
   ```

4. Start V4 from a read-only artifact directory with `TRUSTGATE_MODEL_SHA256`
   injected from a trusted release record. Development can use
   `http://127.0.0.1:8081/predict`. For production, configure an authenticated
   endpoint for V4 if it is enabled. Configure the mandatory Contract 1.0 DLP
   and Document & RAG endpoints and exact versions, plus the advisory
   Phishing and Behavioral endpoints when supplied. Obtain teammate startup
   commands with their compatible deployment artifacts. No approved commands
   for those Contract 1.0 services are available in the fetched refs. Load
   model credentials, private addresses, and CA bundles in both process
   environments before startup. Use `TRUSTGATE_COMBINED_AI=1` in both.

   ```powershell
   Set-Location E:\TrustGate\security-engine\member01_model
   Get-FileHash artifacts_v4\model.json -Algorithm SHA256
   python -B inference.py --port 8081
   ```

5. Use separate PowerShell sessions for the backend and a watcher per
   intended tenant. Keep `TRUSTGATE_COMBINED_AI=1` on each release process.
   Start with the local provider for synthetic acceptance checks. With an
   approved provider, the alternatives are `npm.cmd run start:integrated`
   (Gemini) and `npm.cmd run start:integrated-openai` (OpenAI).

   ```powershell
   Set-Location E:\TrustGate\TrustGate-backend
   $env:TRUSTGATE_COMBINED_AI = '1'
   npm.cmd run start:integrated-local
   ```

   ```powershell
   Set-Location E:\TrustGate\TrustGate-backend
   $env:TRUSTGATE_COMBINED_AI = '1'
   $env:TRUSTGATE_ORGANIZATION = 'default'
   $env:TRUSTGATE_VAULT_SCANNER = 'defender'
   npm.cmd run vault:watch
   ```

6. With the retention identity in its own session, preview the cleanup.
   Schedule `npm.cmd run postgres:retention -- --apply` only after approving
   the preview, backups, and retention window. Confirm the scheduler skips
   overlapping jobs. Do actual delete checks on disposable fixtures only.

   ```powershell
   Set-Location E:\TrustGate\TrustGate-backend
   npm.cmd run postgres:retention -- --dry-run
   Invoke-RestMethod http://127.0.0.1:3000/health
   ```

## One end-to-end acceptance pass

Run against an isolated deployment using synthetic accounts, documents and
Slack fixtures. Record revision, versions and outcomes without retaining
tokens, prompts, OTPs, or personal data. The following are live gates still
to run after the dependencies are provisioned.

- [ ] In the signed-in frontend, use DevTools Network to inspect credentialed
  `GET /api/auth/me`, `GET /api/security/models` and
  `GET /api/security/models/health`. Process health confirms startup.
  Both mandatory models must be ready for every required stage. Document
  any permitted advisory degradation if a teammate service is absent.
- [ ] Restart the API with a valid test session, confirm it remains valid,
  then verify suspension, logout, permission change and MFA recovery-code
  rotation revoke affected sessions. Confirm MFA rejects a reused code and
  tenant switching checks the destination membership and factors. Try the
  same IDs in a second tenant and confirm access is denied.
- [ ] Upload a synthetic scoped PDF. Confirm it is unreadable while pending.
  Start the approved scanner/watch process and verify it is indexed and an
  authorized Enterprise Chat user gets a correct citation. Confirm a
  different tenant and out-of-scope user receive no document or history
  content. Verify vector retrieval with a paraphrased English query when
  embeddings are enabled. Check that a synthetic Slack import is scoped.
- [ ] Exercise General and Enterprise Chat history in both legacy and cursor
  modes. Change a document scope using the current version, verify stale
  writes are rejected, and verify previously saved document answers remain
  hidden after the permission change. Check incident visibility and the
  authenticated alert stream during revocation or a tenant switch.
- [ ] Exercise deterministic denials, V4 uncertainty, a synthetic DLP finding
  with a Unicode span, and Document/RAG blocking. Confirm the generation
  fixture receives masked text. Stop each mandatory service in turn and
  confirm HTTP 503 for affected requests and pending Vault documents. Have
  a mandatory service return contract-valid REVIEW and confirm HTTP 409
  without provider release. Restore each service and confirm readiness.
- [ ] Archive a synthetic document, verify it is hidden, then purge it and
  verify source history and chunks are removed with metadata-only audit.
  Confirm a live document cannot be purged. Dry-run retention across both
  tenants, then apply on disposable expired fixtures and verify only
  eligible data is gone. Check backup and restore limits in the runbook.
- [ ] Confirm the browser uses the approved HTTPS origin, retains secure
  cookie attributes, handles 409/428 scope conflicts and 429 with
  `Retry-After`, and displays 503 inspection failure without an answer.

## Baseline verification before the networking sprint

One complete backend run returned **147 passed, zero failed or skipped**.
OpenAPI 3.1 validation and route/method smoke checks passed for **44**
operations, with **43** response bodies validated. Shared Draft 2020-12
schemas passed five model fixture groups. Backend tests exercised storage,
model, scanner and authorization behavior with fixtures. No live migration,
provider call, antivirus scan, combined deployment or model retraining was
performed for Tasks 31–32. Production release is blocked by the mandatory
model contract dependencies and the outstanding live acceptance pass.

## Secure model networking verification

The final backend suite on `feat/secure-model-connectivity` passed **151 tests**,
including four transport regressions. A local HTTPS fixture on a private IPv4
address accepted the configured CA, hostname, and key with an injected DNS
answer. The client rejected the wrong CA and hostname before sending an HTTP
request. Teammate endpoints, Docker DNS, and the deployed network remain to be
verified with the [Member 04 handover](MEMBER04_MODEL_NETWORKING_HANDOVER.md).
