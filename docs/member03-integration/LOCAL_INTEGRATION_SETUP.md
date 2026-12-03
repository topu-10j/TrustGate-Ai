# Local Model API Integration Setup

## Host development

Start Member 04's service separately on port 8000, then configure the backend
environment. Set the key from a local secret manager or a secure prompt; never
put it in frontend `.env` files, Vite variables, source, or Git.

PowerShell example:

```powershell
$env:MODEL_API_BASE_URL = "http://127.0.0.1:8000"
$env:MODEL_API_KEY = "<locally-supplied-secret>"
$env:MODEL_API_FAILURE_POLICY = "closed"
$env:MODEL_API_TIMEOUT_SECONDS = "3"
$env:TRUSTGATE_SCANNER_TIMEOUT_MS = "15000"
Set-Location C:\path\to\TrustGate-Ai\TrustGate-backend
npm.cmd run start:integrated-local
```

The integrated backend mode requires the PostgreSQL configuration already
documented in the backend README. `GET /health/ready` checks the model service;
it is not called automatically for every prompt. The API key is sent only in
the server-side `x-api-key` header.

To disable hosted inference, unset both `MODEL_API_BASE_URL` and
`MODEL_API_KEY`; the scanner returns to the existing local-only behavior.
Setting only one is an error. For controlled review operation, set
`MODEL_API_FAILURE_POLICY=review`. A standalone scan then returns
`model_analysis.status=REVIEW_REQUIRED`; integrated chat returns 503 rather
than retrieving context or calling a provider.

## Docker networking

There is no tracked Compose file in this repository, so an exact service
hostname is not known. Set `MODEL_API_BASE_URL` to the actual service name from
the Compose configuration, such as `http://<model-api-service-name>:8000`.
Do not use `localhost` from the backend container to reach another container.
If the model server runs on the Windows host rather than in Compose, Docker
Desktop commonly exposes it to containers through `host.docker.internal`; verify
that in the target environment before use.

## Verification commands

From `security-engine`:

```powershell
& .\.venv\Scripts\python.exe -m pytest -q
```

From `TrustGate-backend`:

```powershell
node --test
```

The mocked integration tests need neither a live Model API nor a frontend
build. A live test should only be reported after the readiness endpoint,
authenticated POST, response schema, timeout behavior, and Docker route have
been exercised against the authorized Member 04 environment.
