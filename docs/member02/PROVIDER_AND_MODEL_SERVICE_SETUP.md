# Provider credentials and private model service handoff

This guide is for local integration and handoff. It does not create third-party credentials, alter the Member 01 shared contract, or enable unsupported browser-to-model calls.

## Credential ownership

- **Gemini:** the project owner creates a Google AI Studio API key in their own Google account. Put it only in `TrustGate-backend/.env` as `GEMINI_API_KEY`. Never paste it into chat, source code, frontend variables, screenshots, or GitHub.
- **OpenAI:** if the backend is configured for OpenAI, the project owner creates the key in their OpenAI platform account and supplies it privately to the backend operator as `OPENAI_API_KEY`. This project does not require a key until that provider is selected.
- **Member 01 / Member 03 / Member 04 model services:** each owner must supply the agreed private service URL and the authentication method (if any) through the team's approved secret-sharing channel. The current shared contract v1.0 specifies internal `GET /health` and `POST /v1/predict`; it does not define API-key authentication or the backend orchestration environment-variable names. Do not invent or assume those details. Agree them with Member 01 before wiring credentials.
- **Member 02 phishing and behavioral services:** these are local internal services on ports 8001 and 8002 by default. Their contract does not currently define API-key authentication. Keep them private and do not expose them directly to browsers or the public internet.

## Safe local setup

1. Copy `TrustGate-backend/.env.example` to `TrustGate-backend/.env`.
2. Create a Gemini API key in the provider's own console, then enter it locally as `GEMINI_API_KEY`. Do not commit `.env`.
3. Configure PostgreSQL credentials locally if integrated mode is required.
4. Start the backend and the two Member 02 model services using their respective READMEs.
5. From the repository root, run `node scripts/member02/integration-preflight.mjs` to check required local health endpoints. Optional Member 01/03/04 service URLs can be supplied after their owners confirm the endpoints.

The preflight intentionally reports only whether a credential is present. It never prints key values and does not claim that a provider key is valid. A real provider smoke test is a separate operation and may incur provider usage charges.

## Team handoff fields to confirm

Before enabling five-model orchestration, obtain from each owner:

- model ID and owner;
- private base URL and health endpoint;
- exact request/response schema version;
- auth type and secret variable name, if required;
- timeout budget and fail-closed behavior;
- deployment network route and health evidence.

The backend must remain the only orchestration/authz authority. The frontend must not receive provider or internal model-service secrets. Required-model failures must fail closed under the shared contract.

## Optional Member 02 Docker services

The repository includes an optional Compose overlay at
`docker-compose.member02.override.yml`. It adds the two trained Member 02 model
services to the existing `app_net` without publishing their ports on the host:

- `http://phishing-model:8001/health` and `/v1/predict`
- `http://behavioral-model:8002/health` and `/v1/predict`

From the repository root, after preparing the staging `.env` values required by
Member 04, start both Compose files together:

```sh
docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml up -d --build
```

Check service status and logs with:

```sh
docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml ps
docker compose -f docker-compose.staging.yml -f docker-compose.member02.override.yml logs -f phishing-model behavioral-model
```

These are internal model APIs, not browser endpoints. The Member 01 backend
must add the approved authenticated proxy/orchestrator and configure its
service URLs before the frontend can use live model results. The overlay does
not guess backend environment-variable names, does not add an undocumented
`x-api-key` requirement, and does not change the Member 04 staging compose file.
The Docker build and container health checks still need to be executed on a
host with Docker Engine and Compose installed.
