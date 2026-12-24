# Phase 4 Threat Intelligence and SIEM

The Phase 4 branch starts at upstream main SHA `169d9c97baef8020740fa0d8f82e4cebf60986c5` in a separate worktree. Existing branches and draft PRs #20, #21 and #22 were preserved.

## Audit and implementation

Threat Intelligence already had authenticated lookup and refresh, supported indicator validation, fixed feed URLs, a limited network response reader, PostgreSQL indicator matching, and redacted query records. The missing application connection left it outside backend security workflows. There was no durable external SIEM delivery path. Feed errors were also converted to empty successful results before refresh could record a failure.

The backend now exposes `POST /api/security/indicators/check` with existing cookie authentication, Origin enforcement, the admin rate-limit group, and `incidents.read` authorization. It validates a single indicator and sends it to the configured lookup service. Submitted URLs are lookup data. The backend never fetches those URLs. A matched indicator records a tenant-local incident and redacted audit decision. A false result is an indicator lookup outcome and does not clear content or change model decisions. The service's raw indicator, source text and threat description are excluded from the response and application logs. Unavailable, invalid or oversized replies produce HTTP 503.

Migration 31 adds the new incident type, a tenant-local outbox, and an incident insert trigger. Every newly inserted incident is enqueued in the same transaction, including prompt blocks, rejected files and cooldowns from existing workflows. Old incidents are retained without automatic backfill. Failed incident transactions leave no orphan event. Migrations are idempotent and require consumers stopped and runtime grants reapplied.

`node TrustGate-backend/scripts/forward-siem.js` performs a bounded forwarding pass over registered tenants. Schedule it using an operations job runner. Ten due rows per tenant are claimed with `FOR UPDATE SKIP LOCKED`. Network calls have a three-second deadline. Failed deliveries persist exponential retry times and stop after five attempts. Failed rows remain available for operator-approved recovery. Restarting the job resumes due rows. Acknowledgement and queue updates are transactional, and delivery is at least once. Collectors must deduplicate the stable event ID.

The exported event schema allowlists event ID, schema version, incident type, severity, timestamp, and a hash of the tenant slug. It excludes actors, emails, prompts, indicators, document content and exception text. Tenant hashes are stable pseudonyms and can be guessed from known names. Raw indicator query logs remain redacted by the existing service.

Both integrations reuse the existing address-pinning transport. Production destinations require HTTPS at configured private addresses, hostname and certificate validation, and mounted key files. Redirects are rejected. A private HTTPS SIEM collector or approved relay is required for a public vendor. Arbitrary public endpoints and request-selected destinations are unsupported. Loopback HTTP is available for isolated tests. The feed API still uses fixed vendor endpoints with redirect rejection and bounded downloads.

## Files changed

- Backend connector and durable outbox implementation in `src/security-connectors.js` and `src/postgres-siem.js`.
- Runtime integration in `src/server.js`, `src/organization-backend.js`, `src/api-security.js`, and migration version in `src/database-hardening.js`.
- Forwarding job, synthetic integration harness and regression tests in `scripts/forward-siem.js`, `scripts/verify-phase4.js`, and `test/security-connectors.test.js`.
- Threat Intelligence request-shape validation and feed failure propagation in `security-engine/threat-intel/api.py` and `service.py`, with `test_service.py`.
- Runtime grants, optional Compose variables, staging instructions, OpenAPI lookup route, and this report.

## Actual validation

| Check | PASS | FAIL | BLOCKED |
| --- | ---: | ---: | ---: |
| Full backend Node suite | 162 | 0 | 0 |
| Existing Python security suite | 139 | 0 | 0 |
| Threat Intelligence Python unit checks | 3 | 0 | 0 |
| Shared model contract checks | 14 | 0 | 0 |
| Isolated Docker integration groups | 6 | 0 | 0 |
| Real URLhaus and ThreatFox refresh | 0 | 0 | 1 |
| Real external SIEM delivery and trust/credential validation | 0 | 0 | 1 |
| **Total** | **324** | **0** | **2** |

The backend suite includes existing MFA, session, RBAC, tenant routing, Vault and model transport regressions. New checks exercise lookup authorization and redaction, configuration rejection, bounded responses, and SIEM payload/retry behavior. Existing model transport checks cover literal address connections, DNS rebinding, certificate identity and per-service credentials. The OpenAPI document was parsed and checked for the new route.

Docker Linux 29.10.1 ran separate Phase 4 PostgreSQL and actual FastAPI Threat Intelligence containers. A synthetic reserved domain was seeded into the isolated indicator table. The application HTTP route returned a redacted match, recorded its incident, and inserted an outbox event atomically. A second tenant's outbox remained empty. A local synthetic collector first returned 503, then 204. Two concurrent workers delivered only one success, reusing the event ID. Rollback and five-attempt exhaustion were verified. Initial harness attempts lacked its test MFA key and organization routing initialization. Those harness prerequisites were corrected and final checks ran against fresh disposable databases.

These six integration groups cover authorized lookup with incident/outbox insertion, tenant outbox isolation, durable retry, recovery/concurrent delivery/redaction, transaction rollback, and retry exhaustion. Synthetic credentials stayed in process memory. Container traffic used isolated network HTTP and loopback listeners. Production private HTTPS and external vendor ingestion require target-environment verification. The integration database used an isolated test role with schema creation privileges; production runtime privilege separation is covered by application code, grants and existing tests.

## Dependencies and release limits

Supply approved feed credentials, a private HTTPS intelligence endpoint, a collector or relay with ingestion credentials, trusted certificates and address pins, and a scheduled forwarding job. Real feed and SIEM acceptance remain blocked by their absence. Decide and apply an outbox retention policy before production. Queue history accumulates even when forwarding is disabled. Inspect exhausted events and requeue approved IDs after configuration recovery. A collector may receive duplicates after a process crash or database commit failure.

The explicit lookup route is the new threat investigation workflow. It does not automatically export every URL in prompts or documents to feeds, which would require a separate data-sharing decision. This branch preserves model artifacts and mandatory policy. Production release remains conditional on the external checks and operations prerequisites above.
