# Security Engine Unified Response

The existing local-only response remains backward-compatible when the Model API
is not configured:

```json
{
  "risk_score": 0,
  "risk_level": "LOW",
  "threats": [],
  "decision": "ALLOW",
  "masked_prompt": "..."
}
```

With the optional Model API enabled, the response adds local/model score
separation and a validated model analysis:

```json
{
  "risk_score": 82,
  "risk_level": "CRITICAL",
  "local_risk_score": 10,
  "model_risk_score": 82,
  "threats": [{"type": "EMAIL", "confidence": 0.9, "matched_patterns": ["EMAIL"], "count": 1}],
  "decision": "BLOCK",
  "masked_prompt": "Contact [MASKED_DLP]",
  "model_analysis": {
    "status": "AVAILABLE",
    "overall_status": "BLOCK",
    "max_threat_score": 0.82,
    "integration_mode": "orchestrator",
    "details": [
      {"model": "Sensitive Data (DLP)", "is_malicious": true, "score": 0.82,
       "label": "PII", "confidence": 0.82,
       "spans": [{"start": 8, "end": 25, "type": "EMAIL", "source": "regex"}]}
    ]
  }
}
```

The snippet is illustrative; the actual response includes all validated model
details. The local `risk_score` remains unchanged only in local-only mode. In
integrated mode it is the unified score; `local_risk_score` preserves the
original Member 03 result, and `model_risk_score` is the remote score converted
to the existing 0–100 scale with ceiling. If the service says `BLOCK` or any
detail is malicious, unified score is floored at the existing score-50 BLOCK
boundary. Risk bands reuse existing thresholds.

`model_analysis.status` is:

- `AVAILABLE`: a validated orchestrator result or a successful five-endpoint
  fallback.
- `REVIEW_REQUIRED`: the service/configuration failed under
  `MODEL_API_FAILURE_POLICY=review`; includes only a sanitized `error_code`.

`integration_mode` is `orchestrator` or `individual_fallback`. The latter
records that the orchestrator returned HTTP 500 and the five individual
endpoints all succeeded.

The adapter preserves returned model names, malicious booleans, normalized
scores, DLP labels/confidence, and safe span metadata. It validates status and
numeric ranges, requires all five details, checks span bounds against the text
sent to Member 04, and restricts metadata to bounded category/name fields.
Invalid or partial results are not returned as an `ALLOW`.

## Backend consumption

Member 02 should continue to consume the existing authenticated
`POST /api/security/scan` response. The backend scanner carries through
`model_analysis`, `local_risk_score`, and `model_risk_score`; no frontend key or
new endpoint is required. Integrated chat blocks a unified `BLOCK`. If a
review-required result is returned, integrated chat responds with
`503 MODEL_API_REVIEW_REQUIRED` before retrieval or generation. Unintegrated
local demo chat does not call the scanner and remains outside this integration
path.
