# TrustGate AI - Live Provider Test Report

Team: ROOTx
Owner: Member 01
Baseline: 485f7b0

## Verified Results

- PostgreSQL connection: PASS
- User authentication: PASS
- Gemini API connection: PASS
- General AI Chat: PASS
- Enterprise AI Chat: PASS
- Source citation: PASS
- RBAC: PASS (403 ACCESS_DENIED)
- Prompt injection: PASS (403 PROMPT_BLOCKED)
- Email masking at scanner endpoint: PASS
- Backend automated tests: 84/84 PASS

## OpenAI Status

- Provider implementation: Available
- Automated provider tests: PASS
- Backend startup: PASS
- Live response: FAILED (502 ANSWER_UNAVAILABLE)
- Further live testing: Deferred
- Possible blocker: API billing or quota
- Exact root cause: Not confirmed

## Known Limitations

An earlier intermittent Gemini 502 error did not
recur during successful retesting.
Its root cause remains unconfirmed.

All live tests used synthetic data.
Scanner masking does not independently verify
the outbound cloud payload.
These tests do not establish complete attack coverage.

## Development Decision

Gemini remains the active AI provider.
OpenAI integration is retained for future testing.
No credentials are included in this report.
