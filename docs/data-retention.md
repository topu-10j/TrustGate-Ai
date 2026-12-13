# Data retention and deletion

The integrated API reads chat history for **30 days** and audit events for
**90 days**, unless the operator overrides `TRUSTGATE_CHAT_RETENTION_DAYS`
or `TRUSTGATE_AUDIT_RETENTION_DAYS`. Valid values are 1–3650 days. Set the
same values on the backend and on the retention job. Expired entries are
hidden on read even if the job has fallen behind. These settings do not
expire Vault documents or incident metadata.

## Scheduled job

After migration 30, provision a separate `PGRETENTIONUSER` with CONNECT,
USAGE on registered tenant schemas, SELECT on
`public.trustgate_organizations`, and SELECT on only `id, created_at`
in each tenant's `trustgate_chat_history` and `id, occurred_at` in
`trustgate_audit_events`. Grant DELETE on those two tables. Keep this
role separate from both runtime and migrator. Use `PGRETENTIONPASSWORD`
from the scheduler's secret store and the same verified TLS configuration
as the backend. The role needs no raw chat, audit metadata, or Vault
read grants.

Run the preview from `TrustGate-backend` before enabling cleanup:

```powershell
npm.cmd run postgres:retention -- --dry-run
npm.cmd run postgres:retention -- --dry-run --organization=default
```

Schedule the following with your managed scheduler or Windows Task
Scheduler, daily during the maintenance window. Use **Start in** set to
`E:\TrustGate\TrustGate-backend`, run as a dedicated service account,
inject secrets outside the command line, and configure the scheduler to
skip a run while a previous run is active.

```powershell
npm.cmd run postgres:retention -- --apply
```

For cron use the equivalent `npm run postgres:retention -- --apply` from
the backend directory in a dedicated service job. An absent apply flag
only counts eligible rows. The worker resolves registered organizations
and opens a schema-scoped connection per tenant. Each table deletes at
most 100 batches of 500 rows in one run, with atomic delete statements.
Logs contain tenant identifiers and counts, and no row bodies. Monitor
nonzero exit codes and `batchLimitReached`. After an error, repeat the
dry run to assess remaining work. A preview and a later apply can differ
as rows age or another authorized operator deletes them.

## Permanent Vault deletion

Archive the document, then use `DELETE /api/vault/documents/{id}` with
an Admin session in its tenant. An active document is rejected. The deletion
transaction locks the archived row and cascades to document scopes,
chunks and attached embeddings. It deletes dependent chat history to
avoid retained answer copies, detaches incident references, and records a
metadata-only audit event with actor and document UUID. If the document
came from Slack, a SHA-256 tombstone prevents the same source message
from immediately being imported again. Slack itself retains its own copy.
For a security incident the metadata remains available separately from
the document. The deletion audit event follows the normal audit retention.

## Backups and external copies

SQL deletion removes records from ordinary application reads and future
logical exports. It does not immediately overwrite PostgreSQL pages, WAL,
replicas, snapshots, restored backups, client copies, or approved provider
logs. Choose a separately enforced backup lifetime, for example a proposed
30-day rolling window after recovery and compliance review. Encrypt backups
and restrict restore access. Replay the retention job before exposing a
restored database. Reconcile archived-document deletions against approved
audit exports or a separately controlled deletion ledger on restores that
predate a purge. No backup erasure service or legal-hold workflow is
implemented. Retention settings are operational defaults, not a compliance
certification.
