# Model API Error Handling

The adapter never turns a configured Model API failure into `ALLOW`.
`MODEL_API_FAILURE_POLICY` is `closed` by default; `review` is an explicit
alternative.

| Failure | Adapter behavior | Backend behavior |
|---|---|---|
| Missing one of base URL/key | Configuration error; no API request. | Scanner returns unavailable (closed) or `REVIEW_REQUIRED`. |
| HTTP 401/403 | Sanitized `INVALID_API_KEY`; response body is discarded. | Closed scan fails with 503; review policy yields review-required. |
| Timeout | Sanitized `TIMEOUT`; configured per-request timeout. | Same closed/review handling. |
| Connection/DNS failure | Sanitized `CONNECTION_ERROR`. | Same closed/review handling. |
| Orchestrator HTTP 500 | Try all five individual endpoints concurrently; disclose `individual_fallback`. | If all succeed, combine validated results. |
| Any individual endpoint failure | Propagate sanitized failure; no partial-result `ALLOW`. | Closed scan fails with 503; review policy requires review. |
| Invalid JSON/schema/score/span | Sanitized `INVALID_RESPONSE`; no raw response body returned. | Closed scan fails; review policy requires review. |
| Input over 10,000 characters | Reject before sending. | No model call; scanner error/review, not an allow result. |
| Model says `ALLOW` but a detail is malicious | Keep detail and force unified `BLOCK`. | Chat is blocked before retrieval/provider calls. |
| Review-required model state | Standalone scan returns `WARN` with status and safe code. | Integrated chat returns `503 MODEL_API_REVIEW_REQUIRED`. |

`MODEL_API_TIMEOUT_SECONDS` defaults to 3 seconds per request and accepts
positive values up to 60 seconds. Configure `TRUSTGATE_SCANNER_TIMEOUT_MS` to
cover Python startup plus one request or the orchestrator request and
individual fallback. Its default is 3.5 seconds in local-only mode and 15
seconds when `MODEL_API_BASE_URL` is present.

No prompt text, API key, upstream response body, or raw exception is logged by
the adapter. The subprocess reports only a sanitized error code to stderr;
the backend returns generic scanner errors to clients.
