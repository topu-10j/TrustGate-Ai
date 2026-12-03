# TrustGate-AI Security Threat Model

Assessment date: 2026-12-04
Scope: tracked Python security engine, Node backend, React frontend, local DLP
dataset, PostgreSQL integration code, and documented provider integrations.
This is a repository-level model, not an assessment of a deployed service.

## System and assets

| Asset | Protection goal |
|---|---|
| User prompts and AI responses | Keep credentials and personal data masked; prevent unauthorized or malicious instructions reaching a provider. |
| Company documents and extracted text | Preserve confidentiality by role/scope, integrity through scan/approval gates, and availability. |
| Account roles and session cookies | Prevent impersonation, replay, session theft, and privilege escalation. |
| PostgreSQL records and access scopes | Enforce parameterized queries, least privilege, tenant separation, and transaction consistency. |
| Audit records and security incidents | Preserve useful access/incident evidence without storing prompts, secrets, or provider payloads. |
| Scanner, parser, and child processes | Fail closed on malformed, oversized, unavailable, or ambiguous results. |
| External model/API credentials | Keep server-side, out of logs and client responses; limit data sent to approved records/excerpts. |
| DLP data and model artifacts | Protect provenance, label quality, split isolation, and privacy. Dataset/model deliverables are owned by Member 04; Member 03 awaits their contract for integration review. No learned model is verified in this assessment. |

## Trust boundaries and data flow

1. **Browser → backend:** authenticated API requests use an `HttpOnly`,
   `SameSite=Strict` session cookie; exact CORS origins, host checks, body size,
   and route-specific validation are applied.
2. **Backend → Python scanner:** the backend sends bounded prompt text to a
   local Python child process. The wrapper has a timeout/output cap and
   validates the JSON response shape; failure is reported rather than silently
   allowing a scan.
3. **Backend → PostgreSQL:** account, document, scope, and audit operations use
   parameterized queries and transactions in the reviewed paths.
4. **Upload → scanner → extractor → index:** upload type, size, and signature
   are checked; a private temporary copy is scanned before extraction; ambiguous
   scanner results do not release content.
5. **Backend → AI provider:** only an authorized question and approved,
   scanned/masked excerpts should cross the provider boundary. Provider calls
   use timeouts and sanitized errors. Live cloud calls were not made in this
   assessment.
6. **Backend → audit/incident store:** access decisions and incident metadata
   are recorded without retaining prompt content in the reviewed API path.

## Threat actors

- Unauthenticated internet or local-network caller.
- Authenticated Intern/Employee attempting to access higher-tier content.
- Compromised or malicious Admin uploading poisoned or sensitive documents.
- Malicious content author whose document is later retrieved by RAG.
- Stolen or misused model-provider credential.
- Operator misconfiguration of host, origin, database, scanner, or provider.
- Malicious or compromised dependency, parser, scanner, or external provider.

## STRIDE review

| Threat | Existing controls/evidence | Residual risk |
|---|---|---|
| Spoofing | Stored-account role is authoritative; passwords use scrypt; random opaque sessions expire and logout revokes; tests reject role selection and invalid/expired sessions. | No MFA or external identity provider. Local demo-role mode is explicitly not authentication. |
| Tampering | Strict request schemas; parameterized SQL; transactional account/document scope updates; file signature checks; scanner-before-extraction workflow. | No production database, storage, or proxy was exercised in this task. |
| Repudiation | Audit entries contain role/decision/reason and avoid prompt, token, and record content; incidents support acknowledgement/resolution. | Local audit availability/retention and operational export to a SIEM are not established. |
| Information disclosure | Role/access-tier checks, document/account scopes, masked prompt/excerpt/output, provider tests, and no-store response behavior. | Pattern-based DLP can miss unknown formats; only selected Bangla and Unicode encodings are covered. |
| Denial of service | Bounded request bodies, login attempts/concurrency, session count, upload concurrency/size, scanner queues, timeouts, and output caps. PostgreSQL mode shares session and login-limit state across backend instances. | Demo and JSON local-login modes are process-local; PostgreSQL shared-store behavior still needs live deployment validation. |
| Elevation of privilege | Role derived from account store, Admin-only Vault/incident operations, permission matrix denies unknown values, and SQL scope filters. | No exhaustive live multi-tenant or privilege-fuzz assessment was run. |

## Highest-priority residual risks

1. **No trainable DLP corpus.** The tracked CSV contains three rows, with
   numeric labels but no documented label semantics or provenance. The DLP
   dataset/model/training/evaluation/API deliverables belong to Member 04.
   Member 03 will wait for their implementation and validate only the
   integration contract. The existing audit helper predates the ownership
   clarification and needs Member 04 review.
2. **Heuristic detection coverage.** English and selected Bangla phrases plus
   Unicode compatibility/format-control normalization are useful signals, not
   a general injection, jailbreak, or DLP guarantee.
3. **Local-mode auth state.** Demo and JSON-backed local login keep sessions
   and login attempt counters in process memory. This mode is loopback-only;
   network mode requires PostgreSQL and uses the new shared session/rate-limit
   tables. The new adapter has not yet been exercised against a live database.
4. **No external security operations integration.** No threat-intelligence
   feed, SIEM destination, centralized monitoring, or documented suspension
   policy is configured.
5. **External systems unverified.** Live PostgreSQL, Gemini/OpenAI, deployment
   proxy, antivirus execution, and production browser flows were not exercised
   during this assessment.

## Safe test boundaries

All tests in this assessment use local test servers, synthetic fixtures, and
fake provider boundaries. No third-party system, production service, real
credential, or live attack target was used.
