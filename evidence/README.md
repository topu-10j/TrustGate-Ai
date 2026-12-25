# PR #27 review evidence package

This package is read-only review material for PR #27. It does not change the
source branch, run tests, or touch a database, container, or volume.

## Commit identity and patch

- PR: <https://github.com/topu-10j/TrustGate-Ai/pull/27>
- Base: `1c0957b035b5fb25ff2283fbd89574f04c841f36`
- Head: `b0929878bdea391c26c515c455b3862b8254140d`
- The head commit's parent is exactly the stated base.
- `patch/pr-27-base-to-head.patch` is the complete binary-capable Git patch
  from `git diff --binary --full-index BASE HEAD`. It was byte-compared with a
  second generation from the same commit objects.
- `patch/patch-verification.txt` records the patch source and commit check.

## Sources and files

The GitHub Actions evidence comes from successful run
<https://github.com/topu-10j/TrustGate-Ai/actions/runs/51836986333>, whose head
SHA is the requested PR head. All logs retain their job, step, and timestamp
labels. ANSI terminal control codes were removed. Credential-like values and
sensitive environment values are redacted; see `logs/log-sanitization.txt`.

- `reports/trivy/`: seven actual Trivy JSON reports from the run: six image
  reports (`backend`, `behavioral`, `frontend`, `phishing`, `security-models`,
  `threat-intel`) and the dependency report. Five of the requested twelve
  reports were not attached to the run; no report was regenerated.
- `reports/provenance/`: six actual image provenance JSON files from the same
  artifacts. These are provenance records, not Trivy reports.
- `reports/other-ci/history.json` and `secrets.json`: actual empty JSON outputs
  from the run's history and secret checks.
- `logs/full-workflow-run-sanitized.log`: full Actions run log, sanitized.
- `logs/postgres-runtime-and-rbac-application-integration.log`: full
  `application-integration` job log. It includes PostgreSQL-backed probe output
  and the 7/7 application checks; the probe uses its own disposable CI database.
- `logs/postgres-backup-restore-recovery.log`: full `recovery` job log,
  including the isolated synthetic backup, corruption checksum control, and
  restore-content check.
- `logs/demo-rbac-application-probe-output.log`: actual PASS/result lines
  extracted from the same `application-integration` job; it is an excerpt, not
  a second test run.
- `logs/docker-compose-validation-output.log`: actual `compose_check.py`
  command and result lines from the six container jobs. Each reports Compose
  rendering/security checks for 11 services.
- `logs/model-related/`: actual CI test-job logs for phishing advisory tests,
  behavioral advisory tests, and the combined Python contracts/V4 inference
  suite. These are related unit/contract logs, not five per-model integration
  logs.
- `missing/MISSING-evidence.md`: explicit inventory of unavailable reports
  and standalone integration logs.
- `SHA256SUMS.txt`: SHA-256 for every package file except the manifest itself.
  `SHA256SUMS.txt.sha256` records the manifest's own SHA-256.

## Evidence availability

The exact Actions run retained seven Trivy JSON reports, not twelve. It did
not publish five standalone model integration test logs. The package includes
all related logs that were actually published and marks the missing items;
the README and files do not turn related tests into claims of model
integration coverage.

The available application and recovery CI logs are evidence from disposable
CI fixtures. They are not a claim that any active database was touched or that
Member 1's original interactive runtime logs were recovered.
