# Member 03–Member 04 Model API Integration

## Boundary and verification status

The adapter belongs to Member 03's existing Python Security Engine and is called
through the backend's existing scanner subprocess. It does not duplicate model
training, DLP detection, data, or model hosting. The existing
`POST /api/security/scan` contract remains in place; grounded chat uses the same
scanner before retrieval, model generation, and response release.

The supplied branch `fix/dlp-review-pr11` was inspected at commit
`461fe2ca6481536e7b890901a10a62513e5129d4` (merged as PR #12). The current
source differs from the written response examples:

- The DLP endpoint returns `label`, `confidence`, `ml_label`, `decided_by`,
  and `spans`; it does not return the common `model`, `is_malicious`, and
  `score` fields.
- The orchestrator aggregates `score` and `is_malicious` for every detail.
  The current DLP result lacks those keys, so that endpoint can fail with HTTP
  500. The adapter uses the five individual endpoints only after this observed
  orchestrator HTTP 500 and marks the result `individual_fallback`.
- The actual API source has a hardcoded API-key fallback instead of requiring
  `MODEL_API_KEY`. Member 04 must remove the fallback and make startup fail when
  the environment key is missing before the service is suitable for deployment.
- Readiness currently checks the document model/vectorizer but not DLP model
  readiness. DLP may therefore fail after readiness reports `ready`.
- The non-DLP endpoints in the inspected source include rule-based placeholder
  logic; no detection accuracy or production readiness is inferred from this
  integration.

The local `http://localhost:8000/health/ready` endpoint was unavailable during
this implementation. No live API request or model output is claimed as tested.
There is no tracked Docker Compose configuration in this repository, so a
Compose service hostname cannot be verified here.

## Endpoints

The client supports:

| Method | Path | Purpose |
|---|---|---|
| GET | `/health/ready` | Check `status: ready`; this does not prove DLP readiness in the inspected source. |
| POST | `/predict/document` | Focused document classification. |
| POST | `/predict/prompt_injection` | Focused prompt-injection classification. |
| POST | `/predict/phishing` | Focused phishing classification. |
| POST | `/predict/behavioral` | Focused behavioral classification. |
| POST | `/predict/dlp` | Focused DLP classification and spans. |
| POST | `/predict/orchestrator` | Preferred combined analysis. |

POST requests send `{"text":"..."}`, `Content-Type: application/json`, and
`x-api-key`. The client rejects empty text and input over 10,000 characters
before sending it. The backend's existing scanner/chat limits remain smaller.

## Configuration and privacy

Set `MODEL_API_BASE_URL` and `MODEL_API_KEY` together in the backend process
environment. With neither set, existing local-only scanning remains unchanged.
Setting only one is a configuration error. The key is never read by frontend
code, included in request bodies, returned to callers, or logged.

The original prompt is sent to the configured model service for analysis. Use
only a service authorized to process that data, with an appropriate private
network/TLS and retention policy. The adapter does not log prompts, response
bodies, API keys, or upstream error bodies. Validated DLP spans are applied to
the returned `masked_prompt`.

The base URL is configurable. For a host-run backend and host-run service, use
`http://127.0.0.1:8000`. Inside Docker, `localhost` refers to the backend
container: use the actual Compose service name, for example
`http://<model-api-service-name>:8000`. No service name is assumed by this
repository.

## Risk merge

The local engine's score and weights are unchanged and returned separately as
`local_risk_score`. When the Model API is enabled, unified `risk_score` is
`max(local_risk_score, ceil(max_threat_score * 100))`. If the service says
`BLOCK` or any detail is malicious, the combined score is floored at the
existing score-50 BLOCK boundary; `model_risk_score` still records the
unmodified converted remote score. Existing risk bands and decisions are
reused. The model's original `max_threat_score`, status, detail names,
classifications, scores, and DLP spans remain under `model_analysis`.

An API `BLOCK` or any malicious detail forces the unified decision to `BLOCK`,
even if the API's top-level status conflicts. The model score is not treated as
a calibrated probability.

## Test and use

Mocked contract and backend integration commands are in
[INTEGRATION_TEST_RESULTS.md](./INTEGRATION_TEST_RESULTS.md). See
[LOCAL_INTEGRATION_SETUP.md](./LOCAL_INTEGRATION_SETUP.md) for local and
container configuration.
