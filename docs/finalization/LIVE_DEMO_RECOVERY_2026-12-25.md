# Live Demo Recovery — 2026-12-25

## Outcome

The active backend restart loop was caused by the existing database being at
migration version 30 while the integration runtime requires version 31. The
prior backend image was unavailable. The active project's temporary Compose
context also lacked the General Chat provider source.

## Recovery performed

- Built `trustgate-phase1-1ccfef1-live:backend` from the verified integration
  worktree on `feat/final-integration-2026`, HEAD
  `4802e0c4280b7b84ac09434a54beb6b6d1c9f3c5`.
- Fixed root `.dockerignore` parent-directory exceptions. A cache-only build
  probe confirmed Docker could copy `general-chat-provider.js` and the updated
  `index.js`; the clean backend build transferred 326.29 kB.
- Created a PostgreSQL custom-format backup before migration. It was 91,959
  bytes, passed `pg_restore --list`, and has protected explicit ACLs for the
  current Windows user and SYSTEM. Backup path:
  `C:\Users\Lenovo\AppData\Local\Temp\trustgate-recovery\trustgate-pre-v31-20261225-154829.dump`.
- Ran the existing `--postgres --integrated --migrate` path with the existing
  migrator account. Migration 31 is now recorded in `public` and
  `trustgate_org_phase1_other`.
- Recreated only the backend and resumed the Vault worker, as required by the
  staging runbook. PostgreSQL, frontend, models, updater, and volumes were not
  recreated or removed.
- Preserved the Gemini secret-file environment and read-only mount. Provider
  initialization was verified in the running backend without making a Gemini
  request or displaying/reading secret contents.

Migration 31 creates missing support tables and indexes, adds nullable columns,
and adds constraints as `NOT VALID`. It replaces the SIEM trigger and removes
only expired session-routing rows. It does not drop or truncate data tables.

## Verification

- Backend tests: 176 passed, 0 failed.
- Frontend tests: 74 passed, 0 failed.
- Frontend production build: passed.
- Security-engine tests: 171 passed (one expected duplicate-ZIP fixture
  warning).
- Contract checks: 14/14 passed.
- Backend health: healthy; `/health` HTTP 200.
- Frontend: `https://localhost:18443/` HTTP 200.
- Five security-model containers: healthy. PostgreSQL: healthy. Vault worker
  and ClamAV updater: running.

## Remaining blocker

The local account values available to this session returned HTTP 401 for Admin,
Employee, and Intern. No credentials were guessed or changed. Therefore no
authenticated live Gemini request or live role-permission check was performed.
Automated role and provider tests passed, but they are not live integration
evidence. A successful login using the existing approved demo credentials is
required to complete those checks.

## Uncommitted files

- `.dockerignore` — permits the backend build's required source parent
  directories while retaining the default deny behavior for other context
  files.
- `.gitignore` — ignores only `deploy/secrets/general_chat_api_key`.
- `ci-reports/general-chat-secret.override.yml` remains ignored and untracked.

No commit or push was made.
