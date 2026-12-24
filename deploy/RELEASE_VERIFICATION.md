# Deployment and recovery verification

Run the verification workflow on the exact candidate commit. Require the `verification-gate` status in branch protection. An administrator must configure that protection and required reviewers for the `release-review` environment. The workflows use read-only tokens and full commit pins for actions. They accept pull-request code through `pull_request`, and require no deployment secrets. [GitHub secure-use guidance](https://docs.github.com/en/actions/reference/security/secure-use)

Local equivalents are the package `npm test` commands, `npm run build` in `frontend`, the Python/contract commands in the workflow, and `scripts/ci/application_probe.py`, `backup_probe.py`, `compose_check.py`, `workflow_lint.py`, `scan.py` and `build_image.py`. Use Python 3.12 and Node 22 for runner parity. Install CI Python dependencies using `python -m pip install --require-hashes -r scripts/ci/requirements.lock`. Regenerate that lock through review with `uv pip compile scripts/ci/requirements.txt security-engine/requirements.txt security-engine/requirements-vault.txt --python-version 3.12 --generate-hashes --output-file scripts/ci/requirements.lock`. Advisory packages use their existing frozen uv locks.

Each image build emits a vulnerability report and provenance containing the image ID, tar checksum, checkout SHA and working-tree cleanliness. Scanner and recovery images are pinned in `scripts/ci/scanners.json`. Image publication requires a separately approved release process; this pipeline performs verification and uploads reports. It does not push container images or deploy services.

## Candidate and preflight

1. Review every failed or blocked check. Resolve HIGH and CRITICAL dependency/image findings and review secret scanner results. Document narrowly scoped, approved exceptions with owners and expiry before adding scanner policy. Scanner download or execution errors fail verification.
2. Review acceptance evidence for the integrated candidate. Update `deploy/release-gates.json` only with reviewer identity and links to recorded results. The current file records unresolved product gates from PRs #20–24. GitHub's manual Release readiness workflow checks this evidence after running verification and waits for the configured release-review environment. It does not deploy.
3. Prepare a dedicated deployment project and approved environment outside Git. Verify image digests, database identities, certificate SANs/expiry/trust, per-service keys, network availability, and bind-mount ownership. Preserve the retained MFA encryption key for existing data.
4. Run `python scripts/ci/verify_artifacts.py`, then `python scripts/ci/preflight.py trustgate-<explicit-project>` with the deployment environment injected. It renders Compose in memory and prints no credentials. It checks approved DLP pins, production flags, TLS configuration, required bind sources, sensitive read-only mounts, Unix private-key permissions, private ports, and the Linux engine. No service or volume is modified.
5. Record the candidate Git SHA, immutable image digests, approved artifact manifest, migration version, target project and backup identifier. Migration and deployment commands remain operator-controlled under [staging instructions](STAGING.md). Do not use a shared project name or production volume for acceptance.

## Post-deployment acceptance

Confirm actual service health and certificate identity through verified HTTPS. Authenticate with a synthetic account and inspect the model health endpoint for all five expected versions. Exercise role and tenant denial, MFA replay protection, source revocation and history permissions, an antivirus-clean upload, indexing, and source-grounded Enterprise Chat with correct citations. Record the real HTTP statuses. Test mandatory DLP outage and recovery only in a disposable environment. General Chat requires an approved provider credential. Threat feed and SIEM checks need approved external endpoints and credentials after their integration. Release remains blocked if model review prevents Check #27, if any required external check is unavailable, or if the candidate differs from the tested bytes.

## Backup and restore

The automated `scripts/ci/backup_probe.py` drill creates two random-name PostgreSQL containers on tmpfs with networking disabled. It writes synthetic data, makes a custom-format dump, runs a checksum corruption control, restores into the fresh target and compares the records. Cleanup stops and removes only containers created by that invocation. The drill creates no production backup and provides no application RPO/RTO claim.

For an application recovery exercise:

1. Assign a backup owner, retention period, RPO and RTO. Use an approved destination with encryption and access controls. Inject database credentials through a protected environment or password file. Avoid command-line passwords and CI artifact uploads of real dumps.
2. Use a PostgreSQL version-compatible `pg_dump -Fc` through a verified TLS connection. Retain the approved role/grant bootstrap separately. Include all tenant schemas, incident and history data, Vault document blobs and chunks, and integrated SIEM outbox metadata. Record the dump checksum, source migration version and timestamp.
3. Protect the existing MFA encryption key, certificate/key material, model API credentials and provider secrets using the approved secret backup process. Preserve required key versions for decrypting restored MFA state. Keep plaintext secrets and dump data out of Git and ordinary job logs.
4. Check the encrypted backup and checksum. Create a new isolated database and runtime identity. Restore with `pg_restore --exit-on-error` into an empty target. Reapply reviewed grants and validate runtime privilege separation. Never restore over an existing production or staging database as part of a drill.
5. Verify tenant/schema counts, document hashes, scope memberships and representative history ownership, incident ordering, outbox idempotency, and audit preservation. Revoke restored sessions before exposing a recovered service. Test MFA recovery with the retained key and synthetic enrolled users. Confirm outbox delivery cannot duplicate actions at the collector.
6. Repeat health and authorization acceptance through the actual backend. Record recovery duration, observed data loss against RPO, retained keys, checksum results and reviewer sign-off. Only the operator's approved cutover procedure may switch traffic. Keep the previous deployment available for a planned rollback and preserve its volumes.

## Integrated PR dependencies

| PR | CI support now | Additional integrated acceptance |
| --- | --- | --- |
| #20 | Exact approved weights and all legacy model tests; experimental artifacts receive no approval | New synthetic evaluations may report misses. Require a validated DLP candidate and live Check #27. |
| #21 | Backend provider unit tests, frontend tests and production build | Browser script needs Chromium and Playwright supplied separately. Real provider acceptance needs an approved secret. |
| #22 | Full security and backend suites automatically discover added tests | Frozen hostile-input results and real deployment evidence require explicit review. |
| #23 | Optional Threat Intelligence unit discovery uses the locked psycopg2 dependency; updated backend tests run normally | Migration/grants, restricted worker, collector, scheduling and real feed checks require target configuration. |
| #24 | Vault Python dependencies, Docker builds, Compose security invariants and image scans cover the changed paths | Production trust/rotation, ClamAV freshness and archive-boundary acceptance remain release evidence. |

No pending PR code is imported by this branch. Dockerfiles still contain upstream moving base tags and some unpinned runtime installs. CI scans the resulting images and records findings, but reproducible production images require reviewed digest and dependency lock updates. Update scanner digests through reviewed changes after provenance verification. Security reports expire after seven days in CI. Retain approved release evidence under the organization's retention policy.
