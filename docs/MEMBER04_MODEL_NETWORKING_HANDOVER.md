# Member 04 model networking handover

The API and Vault worker share one model transport for Contract 1.0. The
existing Member 04 gateway uses `X-API-Key`, but its legacy prediction routes
do not implement the shared request and response envelope. Provide native
Contract 1.0 routes or an approved TLS-terminating Contract 1.0 bridge. A
TLS reverse proxy alone cannot translate the contract. Member 01 has left
the teammate routes, model artifacts and Compose configuration untouched.

## Private Docker deployment

1. Put both backend processes and the approved model endpoints on a
   dedicated private network. Allow only the intended callers and avoid
   publishing any model or bridge inference port to the host or the internet.
   Give each endpoint a stable service alias and explicitly managed RFC1918
   IPv4 address. Restrict model service egress to the paths it needs.
2. Serve HTTPS with TLS 1.2 or later on each private endpoint. Put the service
   alias in the certificate’s DNS SAN. Use an IP SAN if the configured URL
   contains a literal private IP. Mount the issuing CA bundle in the backend
   and worker. When a bridge terminates TLS, keep its upstream hop inside an
   approved local boundary or separately authenticate and encrypt that hop.
3. Configure the exact URLs and address lists in both the API and each Vault
   scanner/watcher. A service name is resolved for each call. Every returned
   address must be IPv4 and explicitly listed. The client opens the socket
   using the validated literal and uses the approved service name for TLS
   identity. A redirect, a DNS answer outside the list, a network timeout,
   and an invalid TLS chain or hostname all produce unavailable inspection.

The values below are deployment examples. Choose addresses that belong to the
dedicated model network and issue certificates for the actual aliases. Use the
exact response versions supplied by the model or bridge operator.

```dotenv
TRUSTGATE_COMBINED_AI=1

TRUSTGATE_MODEL_DLP_URL=https://dlp.model.internal:8443/predict/dlp
TRUSTGATE_MODEL_DLP_VERSION=dlp-release-v1
TRUSTGATE_MODEL_DLP_PRIVATE_IPS=172.28.0.10
TRUSTGATE_MODEL_DLP_CA_FILE=/run/model-trust/ca.pem
TRUSTGATE_MODEL_DLP_API_KEY_FILE=/run/model-secrets/dlp-api-key

TRUSTGATE_MODEL_DOCUMENT_RAG_URL=https://document.model.internal:8443/predict/document
TRUSTGATE_MODEL_DOCUMENT_RAG_VERSION=document-release-v1
TRUSTGATE_MODEL_DOCUMENT_RAG_PRIVATE_IPS=172.28.0.11
TRUSTGATE_MODEL_DOCUMENT_RAG_CA_FILE=/run/model-trust/ca.pem
TRUSTGATE_MODEL_DOCUMENT_RAG_API_KEY_FILE=/run/model-secrets/document-api-key
```

`TRUSTGATE_MODEL_DLP_API_KEY` and `TRUSTGATE_MODEL_DOCUMENT_RAG_API_KEY`
are protected-environment alternatives to the corresponding `_API_KEY_FILE`
values. Set exactly one source for each service. The optional model prefixes
`TRUSTGATE_MODEL_INJECTION`, `TRUSTGATE_MODEL_PHISHING` and
`TRUSTGATE_MODEL_BEHAVIORAL` support the same suffixes. `INJECTION` has the
fixed version `member01-tfidf-v4`. [Complete variable template](../TrustGate-backend/.env.example).

## Authentication, rotation and service contract

- The backend sends `X-API-Key` only on POST requests to the approved model
  destination and never follows redirects. Supply the matching credential
  through your secret store to the endpoint. The existing Member 04 gateway
  consumes `MODEL_API_KEY`. Each gateway instance accepts its own key.
  If DLP and Document/RAG share one legacy process, use separately
  authenticated bridge routes or dedicated instances for per-model isolation.
  Reject missing or invalid keys before processing request bodies, and keep
  API keys, prompts and finding excerpts out of logs. Avoid publishing upstream
  error text or request payloads.
- Store a single randomly generated 32–512-character printable ASCII key
  without spaces in each restricted mounted file or protected environment
  value. The client accepts an optional final LF or CRLF on mounted files.
  Mount a directory if you plan to rotate by replacing a file atomically.
  Where the platform presents immutable mounts, roll the containers so both
  clients see the new secret. A changed environment value or CA bundle
  also requires restarting both clients. Auth failures return unavailable
  inspection and do not echo the service response or cause a retry with other
  credentials.
- For rotation without interruption, overlap old and new keys in the approved
  gateway if supported. Update the backend and every worker to the new secret,
  verify authenticated model health, then retire the old key. If the service
  accepts only one key, coordinate a cutover or move the clients to a new
  approved replica. Mandatory operations fail closed during a mismatch.
- Accept Contract 1.0 requests, echo `schema_version`, `request_id` and
  `model_id`, and return the configured `model_version`, risk score, findings
  and latency. DLP supports input, retrieval, output and document stages and
  must return valid half-open Unicode code-point spans for its findings.
  Document/RAG supports retrieval and document stages. Each API must reject
  unsupported model IDs or stages and return 503 when a required artifact is
  unavailable. The health endpoint on the backend probes every stage under a
  shared 1.5-second deadline. [Shared contract](shared-api-contract.md).

## Start and verify

For backend production deployment use `NODE_ENV=production` with
`TRUSTGATE_PASSWORD_POLICY=strong` or leave the policy unset. Provision strong
credentials before network startup. The four-character policy is restricted to
an isolated hackathon demo with `NODE_ENV=development` and
`TRUSTGATE_PASSWORD_POLICY=demo`. Keep demo credentials in a separate database.
The account policy does not control model `X-API-Key` configuration.

Load the same model settings, secrets and CA bundles into the integrated API
and each tenant’s Vault worker. From `TrustGate-backend`, start the processes
in separate shells after schema 30 and runtime grants are in place.

```powershell
npm.cmd run start:integrated-local
npm.cmd run vault:watch
```

For local V4 development, start `python -B inference.py --port 8081` from
`security-engine/member01_model` with the trusted artifact digest and use the
development default loopback endpoint. The bare V4 service is unauthenticated.
Use a trusted authenticated gateway when enabling V4 in production.

1. From an authenticated session with `incidents.read`, call
   `GET /api/security/models/health` and verify that DLP and Document/RAG
   are ready with the expected versions. Confirm from deployment metadata
   that the API and worker see the same trusted service, pins and CA.
2. With synthetic inputs, verify approved DLP masking before provider egress,
   document-stage review behavior, and a retrieval-stage document block.
3. In an isolated deployment, withdraw a mandatory service or rotate to a
   mismatched fixture credential. Verify that protected requests return
   `503 MODEL_INSPECTION_UNAVAILABLE` and Vault documents remain pending.
   Restore the approved configuration and verify all mandatory stages again.

Live readiness remains open until Member 04 supplies the Contract 1.0 endpoints
and the team verifies its private network, TLS, and authentication configuration.
