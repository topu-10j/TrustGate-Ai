# TrustGate staging integration

Run these commands from the repository root against a fresh staging project. Use a separate Compose project name if the host already runs TrustGate. The supplied model and proxy addresses require free `172.28.0.0/24` and `172.29.0.0/24` networks. Only the frontend publishes a host port, at `https://localhost:8443`.

## Prepare credentials and certificates

Provide `PGADMINPASSWORD`, `PGPASSWORD`, `PGTHREATINTELPASSWORD`, `THREAT_INTEL_API_KEY`, `TRUSTGATE_RATE_LIMIT_KEY`, `TRUSTGATE_MFA_KEY`, `DLP_MODEL_SHA256`, and `DOC_MODEL_SHA256` through an untracked Compose environment file or an injected shell environment. The default PostgreSQL image is built from `deploy/postgres/Dockerfile`; set optional `TRUSTGATE_POSTGRES_IMAGE` only when deploying a separately built image with the same PostgreSQL 16 and pgvector 1.0.0 runtime. Give the administrator, runtime, migrator, retention, and Threat Intelligence roles distinct passwords. Keep the migrator and retention passwords out of the long-running backend and worker containers. The rate-limit key is shared across backend instances, and the MFA key is the existing base64-encoded 32-byte workspace key or a fresh key for a disposable installation.

| Mount source | Required material |
| --- | --- |
| `deploy/db-certs/` | `ca.pem`, `server.crt`, `server.key`. Certificate SAN `postgres`. Startup copies the mounted key into memory-backed storage with PostgreSQL ownership and mode `0600`. Restrict host access to the source key. |
| `deploy/model-trust/ca.pem` | Public CA for the five private model TLS endpoints. |
| `deploy/model-certs/{dlp,document,injection,phishing,behavioral}/` | Per-service `tls.crt` and `tls.key` with SANs matching `<service>.model.internal`. |
| `deploy/model-secrets/<service>/<service>-api-key` | Separate 32–512 printable ASCII characters per model. Each file is mounted read-only into its model, backend and Vault worker. Restart the corresponding model when rotating its credential. |
| `deploy/certs/` | Trusted frontend certificate for `localhost` in `staging.crt` and its private key in `staging.key`. |

Use the artifact hashes from the approved Member 04 delivery as the model pins and compare them to the committed artifacts before startup. The V4 pin is fixed in Compose. Use strong account passwords by default. For the isolated localhost demo, set both `NODE_ENV=development` and `TRUSTGATE_PASSWORD_POLICY=demo` before provisioning.

## Initialize and start

```sh
docker compose -f docker-compose.staging.yml build
docker compose -f docker-compose.staging.yml up -d --wait postgres
docker compose -f docker-compose.staging.yml exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -v ON_ERROR_STOP=1 -U trustgate_admin -d trustgate' < deploy/postgres/bootstrap.sql
docker compose -f docker-compose.staging.yml exec postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -U trustgate_admin -d trustgate'
```

In the administrator session use `\password trustgate_migrator`, `\password trustgate_app`, `\password trustgate_retention`, and `\password trustgate_threat_intel` to set each password without putting it in SQL history. Use the same backend and Threat Intelligence runtime passwords supplied to Compose. Keep `PGMIGRATEPASSWORD` in the invoking shell for the one-off commands only. To enable vector RAG, set `TRUSTGATE_VECTOR_RAG=1` before building and create the `vector` extension as the database administrator before migration. Preload the approved Hugging Face cache into Compose's `embedding_cache` volume before startup. Both consumers mount that cache read-only with network lookups disabled.

```sh
# Use an injected shell variable for the migrator password.
docker compose -f docker-compose.staging.yml run --rm --no-deps -e PGMIGRATEUSER=trustgate_migrator -e PGMIGRATEPASSWORD backend npm run postgres:setup
docker compose -f docker-compose.staging.yml run --rm --no-deps -e PGMIGRATEUSER=trustgate_migrator -e PGMIGRATEPASSWORD backend npm run postgres:migrate
docker compose -f docker-compose.staging.yml exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -v ON_ERROR_STOP=1 -U trustgate_admin -d trustgate' < deploy/postgres/grants.sql
docker compose -f docker-compose.staging.yml exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec psql -X -v ON_ERROR_STOP=1 -U trustgate_admin -d trustgate' < security-engine/threat-intel/schema.sql
docker compose -f docker-compose.staging.yml up -d --wait
```

Use `postgres:setup` only on a fresh database. For subsequent migrations, stop backend and worker, run `postgres:migrate`, and reapply grants before restarting. After creating an organization with the migrator role, repeat migration and grants before serving that tenant. Inject `PGRETENTIONUSER=trustgate_retention` and `PGRETENTIONPASSWORD` into a one-off backend container for `npm run postgres:retention -- --dry-run`.

The ClamAV updater downloads definitions on its own network and writes to the signatures volume. The worker mounts that volume read-only. Files remain pending until the worker obtains a confirmed antivirus result and completes mandatory model inspection. Check both services after startup or a signature update failure.

Sign in through the frontend and check `GET /api/security/models/health` with an account that has `incidents.read`. DLP and document/RAG are mandatory. V4, Phishing and Behavioral are advisory. Verify each model reports ready and the expected version. An ordinary container status does not establish successful inference.

To enable General Chat independently, set `TRUSTGATE_GENERAL_CHAT_PROVIDER` to `gemini` or `openai` and optionally set `TRUSTGATE_GENERAL_CHAT_MODEL` to a model available to your project. Set `TRUSTGATE_GENERAL_CHAT_API_KEY_FILE` to an absolute container path and use an untracked Compose override to mount a readable secret file there, read-only, on the backend service. Keep the file outside the build context. With no provider configured, General Chat returns HTTP 503. The separate General Chat provider receives only the screened current prompt and does not enable Enterprise provider egress.

Threat Intelligence uses its own restricted role, internal authenticated `/check` and `/refresh` routes, and a dedicated egress network for the fixed HTTPS feed endpoints. Feed credentials are optional for staging boot. Supply approved `URLHAUS_AUTH_KEY` and `THREATFOX_AUTH_KEY` before refreshing. Lookups do not fetch indicator URLs. New lookup records omit the indicator value. Historical records require a separate retention review. Threat Intelligence is a standalone service and does not change chat or model decisions. External SIEM delivery requires a separately approved sink and verification.

Phase 4 adds authorized backend lookup at `POST /api/security/indicators/check` for accounts with `incidents.read`. Configure `TRUSTGATE_THREAT_INTEL_URL`, `TRUSTGATE_THREAT_INTEL_PRIVATE_IPS`, `TRUSTGATE_THREAT_INTEL_CA_FILE` and `TRUSTGATE_THREAT_INTEL_API_KEY_FILE` on the backend using an untracked override and read-only secret mounts. The service must present HTTPS on its configured private address, for example through an internal TLS proxy in front of its HTTP listener. Lookup accepts a single `value` field. A match records a tenant-local `THREAT_INDICATOR_MATCH` incident. Disabled, failed or invalid service replies return 503.

SIEM forwarding uses an external collector reachable through an approved private HTTPS endpoint or relay. Configure the equivalent `TRUSTGATE_SIEM_URL`, `TRUSTGATE_SIEM_PRIVATE_IPS`, `TRUSTGATE_SIEM_CA_FILE` and `TRUSTGATE_SIEM_API_KEY_FILE` on the backend and the forwarding job. The transport pins resolved addresses, verifies TLS identity, rejects redirects and sends an `X-API-Key` header. Public vendor endpoints require a separately configured private relay. The loopback HTTP option supports isolated tests.

Stop consumers, run the normal migration, apply `deploy/postgres/grants.sql`, and restart consumers. Migration 31 creates each tenant's outbox and adds an atomic incident-insert trigger. Schedule `node scripts/forward-siem.js` with the restricted backend database identity and mounted connector credentials. Each pass processes at most ten events per tenant with a three-second network deadline per event. Concurrent passes use row locks. Delivery is at least once; collectors must deduplicate the stable `eventId`. Five failures exhaust automatic attempts. Operators can review queue counts and reset `attempts` and `next_attempt_at` on specifically approved failed event IDs after correcting configuration. A new pass resumes delivery after a restart.

Exported JSON contains only schema version, event ID, a hash of the tenant slug, incident type, severity and timestamp. Hashes are stable pseudonyms. They do not provide anonymity against guessing known tenant names. Raw indicators, emails, prompts, documents and exception text are excluded. Outbox history needs an operator-approved retention schedule. SIEM availability does not grant access or change model decisions. Existing incident and audit stores remain the local source of truth.
## Credential rotation

- **Model API keys:** Generate a new 32–512 printable ASCII key without spaces, place it in `deploy/model-secrets/<service>/<service>-api-key` with restricted host permissions (`0600`), and recreate the corresponding model service plus `backend` and `vault-worker` (immutable single-file bind mounts require container restart/recreate to reflect inode replacement). Verify `GET /api/security/models/health` reports `ready` for the rotated service.
- **PostgreSQL role passwords:** Rotate passwords with `\password <role>` in an administrator `psql` session (never inside SQL history), update the untracked secret environment source, and recreate only the affected service (`backend`/`vault-worker` for `trustgate_app`, `threat-intel` for `trustgate_threat_intel`, `postgres` for `trustgate_admin`).
- **TLS certificates:** Replace `tls.crt`/`tls.key` (and `ca.pem` if the CA rotates) with SANs matching the service alias (`postgres`, `<service>.model.internal`, or `localhost`). Recreate the affected service so its tmpfs key copy is refreshed. Keep host keys mode `0600`.
- **Rate-limit / MFA keys:** `TRUSTGATE_RATE_LIMIT_KEY` can be rotated across all backend replicas simultaneously (active 1-minute buckets reset). Rotating `TRUSTGATE_MFA_KEY` requires a planned re-encryption migration for enrolled `trustgate_mfa` secrets; never replace it casually on a live database.

## Backup, restore, and rollback

> **Never run `docker compose down -v` on a staging or production project.**

- **Backup (logical, encrypted off-host):**
  ```sh
  docker compose -f docker-compose.staging.yml exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" exec pg_dump -Fc -U trustgate_admin trustgate' > trustgate-backup.dump
  ```
  Encrypt `trustgate-backup.dump` immediately using approved KMS/age/GPG tooling, restrict access, store off-host, and apply an approved rolling retention window (e.g., 30 days after compliance review).
- **Restore (isolated target first):**
  1. Start a clean PostgreSQL container on a separate volume and project name, bootstrap roles (`deploy/postgres/bootstrap.sql`), and restore with `pg_restore --clean --if-exists --no-owner`.
  2. Reapply `deploy/postgres/grants.sql` and `security-engine/threat-intel/schema.sql`, and reset distinct role passwords.
  3. Run `npm run postgres:retention -- --dry-run` (and `--apply` if approved) and reconcile archived-document purges against the deletion audit ledger before exposing traffic.
- **Rollback:**
  Stop application services (`docker compose -f docker-compose.staging.yml stop backend vault-worker frontend`), roll back image tags or Git checkout to the prior approved release, verify migration compatibility (do not downgrade schema blindly), reapply grants if needed, and restart (`up -d --wait`). Keep persistent volumes (`pgdata`, `clamav_signatures`, `embedding_cache`) intact.

## Production approval gates (external dependencies)

The following require real target infrastructure or external security/compliance sign-off before production launch:

1. CA-signed public TLS certificate and DNS/load-balancer termination for the frontend origin.
2. External secrets manager / KMS injection (replacing local bind-mounted files and `.env` templates).
3. Approved external SIEM sink, transport authentication, and payload-redaction acceptance.
4. Approved `URLHAUS_AUTH_KEY` / `THREATFOX_AUTH_KEY` credentials and backend Threat Intelligence workflow integration (if desired).
5. Approved General Chat LLM provider credentials and privacy/DPA sign-off.
6. Encrypted automated off-host backup scheduling, restore drill sign-off, and formal data-retention compliance review.
7. Centralized log aggregation, alerting thresholds, and on-call incident escalation (see `docs/security/07-incident-response-playbook.md`).
8. Host-level firewall/egress controls, container image signing/SBOM attestation, and vulnerability scanning gates (CI Trivy).
