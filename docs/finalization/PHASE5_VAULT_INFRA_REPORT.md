# Phase 5 — Vault & Infrastructure Security Report

- **Branch:** `feat/phase5-vault-infrastructure`
- **Base commit (`origin/main`):** `169d9c9`
- **Worktree:** `.phase5-worktree` (isolated; existing worktrees, branches, containers, and volumes left untouched)
- **Implementation commit SHA:** `951a0b95e86a81e688b3e5a6ea134562facc0ba6`
- **Draft PR URL:** https://github.com/topu-10j/TrustGate-Ai/pull/24

---

## 1. Existing Capabilities (Audited Baseline)

### Vault Security & Processing
- Upload validation (`TrustGate-backend/src/vault-upload.js`): enforces `multipart/form-data`, `5 MiB` file cap (`MAX_FILE_BYTES`), Busboy part/field/file limits, title control-char filtering, `accessLevel` tier check (`public | employee | confidential`), NFC filename validation, MIME allowlist (`pdf | docx | xlsx`), and magic-byte verification (`%PDF-`, `PK\x03\x04`).
- Antivirus inspection (`TrustGate-backend/src/vault-worker.js`): supports `clamav` (default in Linux/Docker with `--no-summary --alert-exceeds-max`) and `defender` (Windows opt-in), writes a private `0600` temp copy, uses a reduced subprocess environment allowlist (no DB/API keys forwarded), and deletes the temp copy in `finally`.
- Safe extraction (`security-engine/extract_vault.py`): enforces `48,000` char output cap, `24 MiB` declared ZIP limit, `1,000` entry limit, rejects encrypted PDFs and >60-page PDFs, uses `defusedxml` for DOCX XML and `openpyxl` read-only mode (`keep_links=False`) for XLSX.
- Queue, status transitions, and recovery (`vault-queue.js`, `vault-scheduler.js`, `postgres-knowledge.js`): `pending_scan -> clean | rejected` with `scan_retry_at` deferral (`+1 minute`), advisory lock (`pg_try_advisory_lock(18473, 2)`), single lock-owning DB session, abort on connection loss, rollback-failure connection discard, `FILE_REJECTED` incident emission without inserting chunks, and graceful `SIGINT`/`SIGTERM` shutdown.
- Authorization & tenant isolation (`postgres-vault.js`, `document-scopes.js`, `postgres-organizations.js`, `postgres-access-admin.js`): `listReadable` and `search` filter by `scan_status = 'clean' AND archived_at IS NULL`, role access tier, and `allDocumentScopesMatch`; archived-only permanent deletion cascades chunks/scopes, removes dependent chat history, detaches incidents, tombstones Slack imports, and records metadata-only audit events; per-tenant schemas (`public` and `trustgate_org_<slug>`).

### Infrastructure Baseline
- `docker-compose.staging.yml` defines 11 services across segmented networks (`db_net` internal, `model_net` internal, `app_net`, `updates_net`, `threat_intel_egress`), with only `frontend` publishing a host port (`127.0.0.1:8443:443`).
- PostgreSQL enforces `verify-full` TLS (`pg_hba.conf` `hostssl`), SCRAM auth, distinct roles (`trustgate_migrator`, `trustgate_app`, `trustgate_retention`, `trustgate_threat_intel`), and `log_parameter_max_length=0`.
- All five model APIs run on fixed private IPs (`172.28.0.10`–`172.28.0.14`) over TLS with pinned SHA-256 digests and separate `X-API-Key` files.
- `model-transport.js` prevents DNS rebinding, connects to validated RFC1918 IPv4 literals, verifies TLS 1.2+ CA and hostname identity, rejects redirects, and reads rotated API keys from mounted files.
- Threat Intelligence (`security-engine/threat-intel/`) requires `THREAT_INTEL_API_KEY` (constant-time compare), uses dedicated DB role `trustgate_threat_intel`, refuses feed redirects, bounds feed reads (`8 MiB`), and redacts logged query values (`[redacted]`).

---

## 2. Completed Implementation (Phase 5 Hardening)

| Area | File(s) | Change |
| --- | --- | --- |
| Vault extractor hardening | `security-engine/extract_vault.py` | Added zip-slip rejection (`..`, leading `/`, `\`, `\x00`), macro container rejection (`vbaProject.bin`, `vbaData.xml`, `vbaProjectSignature.bin`), bounded stream read for `word/document.xml` (prevents spoofed `file_size` zip bombs), bounded read for `text/plain`, and exception handling for `DefusedXmlException`, `ElementTree.ParseError`, `PdfReadError`, `EmptyFileError`, and `InvalidFileException` so malicious/corrupt files exit `2` (`{"error":"unreadable"}`) and are rejected immediately instead of looping in `deferScan`. |
| ClamAV exit-0 ambiguity check | `TrustGate-backend/src/vault-worker.js` | Required `clamscan` exit `0` stdout to contain `${file}: OK` **and** no `${file}: ... FOUND` line before releasing a file for extraction. Preserved existing exit-`1` detection semantics (confirmed by `integrated-backend.test.js`). |
| PostgreSQL least-privilege retention | `deploy/postgres/grants.sql` | Revoked table-level `SELECT` from `trustgate_retention` on `trustgate_chat_history` and `trustgate_audit_events` and granted column-level `SELECT (id, created_at)` and `SELECT (id, occurred_at)` plus `DELETE`, matching `docs/data-retention.md` and `src/retention.js`. |
| Nginx HTTPS & headers | `deploy/nginx/staging.conf` | Added `server_tokens off;`, `ssl_protocols TLSv1.2 TLSv1.3;`, explicit modern cipher list, `ssl_session_cache`, `ssl_session_tickets off;`, and strict security headers (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`) on static SPA routes (`/`). |
| Non-root model & threat-intel images | `security-engine/Dockerfile`, `security-engine/threat-intel/Dockerfile`, `security-engine/threat-intel/.dockerignore` | Added non-root `app` user to both images and added a strict `.dockerignore` allowlist for `threat-intel`. |
| Compose hardening | `docker-compose.staging.yml` | Added `json-file` log rotation (`max-size: "10m"`, `max-file: "3"`), `security_opt: ["no-new-privileges:true"]`, `mem_limit`/`cpus`/`pids_limit` on all 11 services, non-root tmpfs TLS/secret staging entrypoints for `dlp-model`, `document-model`, and `injection-model` (matching `phishing-model` and `behavioral-model`), and health checks for `vault-worker`, `clamav-updater`, and `frontend`. |
| Runbook & production gates | `deploy/STAGING.md` | Documented credential rotation procedures (model keys, DB passwords, TLS certs, rate-limit/MFA keys), encrypted logical backup/isolated restore/rollback procedures (no `down -v`), and 8 external production approval gates. |
| Regression tests | `TrustGate-backend/test/vault-security-phase5.test.js`, `security-engine/tests/test_vault_extractor.py` | Added 6 Node regression tests and 6 Python extractor security tests covering mixed ClamAV verdicts, `BLOCK`/`REVIEW`/`MANDATORY_UNAVAILABLE` transitions, zero-chunk rejection with `FILE_REJECTED`, tenant slug validation, hardening config assertions, bounded TXT extraction, zip-slip, macros, corrupt/duplicate ZIPs, and `defusedxml` DTD/entity blocking. |

> **Security invariant check:** Mandatory DLP and Document/RAG remain enabled (`TRUSTGATE_COMBINED_AI=1`), no thresholds were weakened, no model artifacts were replaced (8/8 SHA-256 digests verified unchanged), and no existing Docker volumes or worktrees were modified or deleted.

---

## 3. Infrastructure Security Checklist (16 Checks)

> **Note:** No standalone 16-item source checklist file exists in the repository (`origin/main` or `docs/`); it was only referenced by summary in `MEMBER04_FINAL_DELIVERABLES_REPORT.md` and `docs/FINAL_SUBMISSION_READINESS.md`. The 16 checks below cover every infrastructure security requirement specified for Phase 5.

| # | Infrastructure Check | Status | Verification Evidence |
| ---: | --- | --- | --- |
| 1 | PostgreSQL TLS (`verify-full` & `hostssl`) | **PASS** | `pg_hba.conf` requires `hostssl ... scram-sha-256`; live isolated DB refused plaintext (`ssl: false`) and accepted TLS 1.2+ with ephemeral CA. |
| 2 | PostgreSQL least-privilege roles | **PASS** | Verified live: `trustgate_app` lacks `CREATE` and Threat Intel table access; `trustgate_retention` can only `SELECT (id, created_at)` / `(id, occurred_at)` and is denied `question`, `actor_email`, and `trustgate_vault_documents`; `trustgate_threat_intel` lacks `CREATE` and access to accounts/vault. |
| 3 | Cross-tenant database isolation | **PASS** | Dual-tenant migration (`public` + `trustgate_org_beta`) verified live; document inserted in `public` returned 0 rows from `trustgate_org_beta`; invalid slugs rejected in unit test. |
| 4 | Model-to-backend authentication | **PASS** | All 5 models (`dlp`, `document`, `injection`, `phishing`, `behavioral`) rejected missing `X-API-Key` and wrong `X-API-Key` with HTTP `401`. Threat Intel rejected missing/wrong keys with `401`. |
| 5 | Private model networking & DNS pinning | **PASS** | `model_net` inspected `Internal: true`; model ports unpublished; `model-transport.js` unit tests verify RFC1918 literal pinning, DNS rebinding rejection, and redirect blocking. |
| 6 | Model TLS chain & hostname verification | **PASS** | All 5 models rejected untrusted CA and wrong hostname (IP literal vs DNS SAN) during live probes; authenticated `/api/security/models/health` reported all 5 `ready` with exact expected versions. |
| 7 | Approved model artifact digest pinning | **PASS** | All 8/8 committed model weight and pinned LF metadata SHA-256 digests matched approved values (listed below). |
| 8 | Credential storage & rotation procedure | **PASS** | Read-only per-service bind mounts copied into service-private `tmpfs` (`0600`). Rotation runbook added to `deploy/STAGING.md`; `model-transport.test.js` verified key reread on rotation. *(Automated KMS rotation is an external production dependency.)* |
| 9 | Docker build contexts (`.dockerignore`) | **PASS** | Allowlist `.dockerignore` verified at root, `frontend/`, `security-engine/`, and newly added `security-engine/threat-intel/.dockerignore`. |
| 10 | Secret absence from image layers | **PASS** | Audited `/app` and `/opt` inside all 4 rebuilt images (`trustgate-phase5:{backend,model,intel,frontend}`): zero `.env`, `*.key`, `*-api-key`, or TLS cert files found. |
| 11 | Non-root runtime execution | **PASS** | Live process inspection confirmed non-root UIDs for all 8 app/model/intel serving processes (`backend=1000`, `vault-worker=1000`, `dlp/document/injection/phishing/behavioral/threat-intel=100`). Note: `runuser` runs as PID 1 in the 5 model containers to stage `0600` tmpfs secrets before dropping to UID `100`. |
| 12 | Nginx HTTPS & security headers | **PASS** | Live HTTPS check confirmed `Server: nginx` (no version), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`. |
| 13 | Logging rotation, resource limits & `no-new-privileges` | **PASS** | Verified via `docker inspect` across running services: `max-size: 10m`, `Memory` limit set, `PidsLimit` set, and `no-new-privileges:true` active. |
| 14 | Health checks & network segmentation | **PASS** | `db_net` and `model_net` inspected `Internal: true`; only `frontend` publishes a host port; Compose defines health checks for all 11 services; all 10 core services started healthy/running. |
| 15 | Backup/restore & ClamAV signature isolation | **PASS** | `pg_dump -Fc` produced a valid `101,837`-byte archive; `retention --dry-run` succeeded under restricted `trustgate_retention`; `clamav_signatures` mounted `:ro` in `vault-worker`. *(Automated encrypted off-host backup scheduling is an external dependency.)* |
| 16 | External SIEM, public CA TLS & feed refresh | **BLOCKED** | No approved external SIEM sink/credentials, CA-signed public certificate, `URLHAUS_AUTH_KEY`/`THREATFOX_AUTH_KEY`, or General Chat provider credentials exist in this isolated environment. |

**16 Infrastructure Checklist Totals:** **15 PASS, 0 FAIL, 1 BLOCKED**

---

## 4. Exact Verification Counts

| Suite / Check | PASS | FAIL | BLOCKED / SKIPPED | Notes |
| --- | ---: | ---: | ---: | --- |
| 16 Infrastructure checklist items | **15** | **0** | **1** (BLOCKED) | Check #16 requires external infra/credentials |
| `TrustGate-backend` `npm test` | **164** | **0** | **0** | 158 existing + 6 new (`vault-security-phase5.test.js`) |
| `security-engine` `pytest tests` | **145** | **0** | **0** | 139 existing + 6 new (`test_vault_extractor.py`) |
| `contracts/check_contracts.py` (in container) | **14** | **0** | **0** | Contract 1.0 schema checks |
| Model weight & metadata SHA-256 digests | **8** | **0** | **0** | Exact match with `docs/FINAL_SYSTEM_INTEGRATION_REPORT.md` |
| `docker compose -f docker-compose.staging.yml config --quiet` | **1** | **0** | **0** | Exit code 0 |
| Isolated Docker live suite (`trustgate-phase5-iso`) | **18** | **0** | **0** | Rebuilt images, dual-tenant PG, 5-model auth/TLS, Nginx headers, Threat Intel redaction, DLP outage/recovery, worker restart |

> **Honest run log:**
> - First backend test run failed 1 existing test (`integrated-backend.test.js:246`) because our initial `vault-worker.js` draft required explicit `FOUND` on `clamscan` exit `1`; restored the repository's exit-`1` detection contract while keeping our stronger exit-`0` (`OK` without `FOUND`) check. Re-run: `164/164 PASS`.
> - First `pytest` run failed 1 new assertion (`test_rejects_zip_slip_and_backslash_entries`) because Python's `zipfile.writestr` on Windows normalizes `\` to `/`; tested `_safe_zip_member("word\\evil.xml")` directly plus subprocess tests for `../evil.xml` and `/etc/passwd`. Re-run: `145/145 PASS`.
> - First isolated Docker run reported `12 PASS / 3 FAIL` due to two harness issues: (1) Python 3.13 requires `basicConstraints=critical,CA:TRUE` + `keyUsage=critical,keyCertSign,cRLSign` on the ephemeral test CA cert; (2) PID 1 in model containers is `runuser`, which supervises the non-root UID `100` Python child. Fixed both in the verification harness and re-ran cleanly: `18/18 PASS, 0 FAIL`.
> - Host Python lacked `jsonschema`, so `contracts/check_contracts.py` ran inside the model container (`14/14 PASS`).
> - Live `clamav-updater` internet signature download was skipped in this isolated run (prior acceptance check #22 recorded daily revision `28212`); ClamAV verdict logic was tested via unit/regression suites.

### Verified Model & Metadata SHA-256 Digests (8/8 Match)
- `security-engine/dlp/models/dlp_model.joblib`: `86b68bfd2b76b2d05e4c257e829e95626269a282fce43b2f4621e59ec3325c0c`
- `security-engine/dlp/models/doc_model.joblib`: `a80d4ff7aa753e76468bf4f5326a770aaf423d08268447a9cdecc7a9c1df8e57`
- `security-engine/member01_model/artifacts_v4/model.json`: `a16bbb8850010bb2c9343d818cb9456d6cedcf97f9275262653552ec6e898f88`
- `security-engine/member01_model/artifacts_v4/metadata.json`: `2aff6bbb1e4819a810035e1d4102736fe396b3678e5a39d33eded50f1f212e9c`
- `ai-models/phishing-detection/artifacts/phishing_model.npz`: `746b411edfa06dd1fd1c1a81bb200f48e16dc992761da08ad9ee8f4fefe87cea`
- `ai-models/phishing-detection/artifacts/model_meta.json`: `b00ba45d51767c4f18b4fdbf1c09600bc6f650d59d504705954aaa462446e97c`
- `ai-models/behavioral-threat-detection/artifacts/behavioral_model.npz`: `7b486d444124676d0d78a6e48c5f78122e6a94fb0f36a5af2d226d671c9c145a`
- `ai-models/behavioral-threat-detection/artifacts/model_meta.json`: `aa28a790fa86094eee90c0bb060c7df837eebdf2a3467715cc0cb96f984e4101`

---

## 5. Security Risks & Remaining Dependencies

1. **External SIEM delivery & redaction (BLOCKED):** Local audit (`trustgate_audit_events`), incidents (`trustgate_security_incidents`), and authenticated SSE (`/api/security/alerts`) exist, but no external SIEM sink, forwarder, or credentials are provisioned.
2. **Public CA TLS & secrets manager (External approval required):** Staging uses bind-mounted local files and self-signed/internal CA certificates. Production requires CA-signed public TLS and KMS/Vault secret injection.
3. **Live grounded retrieval (Preserved fail-safe limitation):** Prior acceptance check #27 (`409 MODEL_REVIEW_REQUIRED`) occurs because `dlp-release-v1` assigns `P(SAFE) < 0.50` on benign queries/chunks; the mandatory review gate was intentionally preserved without retraining or threshold weakening.
4. **Threat Intelligence feeds & General Chat provider (BLOCKED):** External `URLHAUS_AUTH_KEY`, `THREATFOX_AUTH_KEY`, and LLM provider credentials are not available in isolated testing.
5. **Model container PID 1 supervisor:** `runuser` runs as PID 1 in the 5 model containers solely to stage `0600` tmpfs credentials and immediately spawns the serving `python`/`uvicorn` process as UID `100`.
6. **Automated encrypted off-host backups & restore drills:** Manual `pg_dump` was verified (`101,837` bytes), but scheduled off-host encryption, key management, and retention compliance sign-off require real target infrastructure.
7. **Image-layer check scope:** The automated secret audit inspected `/app` and `/opt` inside the 4 rebuilt images; full SBOM/Trivy container-image scanning remains governed by `.github/workflows/security.yml` in CI.
8. **Password-policy reminder:** `strongPasswordPolicy` (`minimum: 16`) remains enforced by default in production (`NODE_ENV=production`); `demo` (`minimum: 4`) is strictly restricted to `NODE_ENV=development`.

---

## 6. Files Changed

- `TrustGate-backend/src/vault-worker.js`
- `TrustGate-backend/test/vault-security-phase5.test.js` (new)
- `security-engine/extract_vault.py`
- `security-engine/tests/test_vault_extractor.py` (new)
- `security-engine/Dockerfile`
- `security-engine/threat-intel/Dockerfile`
- `security-engine/threat-intel/.dockerignore` (new)
- `deploy/postgres/grants.sql`
- `deploy/nginx/staging.conf`
- `deploy/STAGING.md`
- `docker-compose.staging.yml`
- `docs/finalization/PHASE5_VAULT_INFRA_REPORT.md` (new)

---

## 7. Commit SHA & Draft PR URL

- **Branch:** `feat/phase5-vault-infrastructure`
- **Target:** `main` (DRAFT PR — do **not** merge; Phase 6 not started)
- **Implementation Commit SHA:** `951a0b95e86a81e688b3e5a6ea134562facc0ba6`
- **Draft PR URL:** https://github.com/topu-10j/TrustGate-Ai/pull/24
