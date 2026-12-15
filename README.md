# TrustGate AI · Team ROOTx

TrustGate AI is an academic prototype for authenticated Enterprise Chat over authorized internal documents. Its React frontend connects to a Node.js backend with PostgreSQL accounts, MFA, role and tenant isolation, audit history, and a document Vault. The recovered deterministic scanner and the Node.js Combined AI Orchestrator handle security inspection.

## Run the full staging stack

Use Docker Engine with Compose v2, a **fresh project**, and the TLS certificates, private model secrets and distinct PostgreSQL credentials described in [the staging guide](deploy/STAGING.md). The frontend uses same-origin HTTPS at `https://localhost:8443`. PostgreSQL and all five private model APIs have no published host ports.

- The default password policy requires 16 characters. For the isolated demo set both `NODE_ENV=development` and `TRUSTGATE_PASSWORD_POLICY=demo` before provisioning four-character accounts. Production rejects that policy.
- DLP and Document/RAG are mandatory at their assigned stages. Injection/Jailbreak, Phishing and Behavioral are advisory. The Threat Intelligence service offers an authenticated internal lookup and feed refresh. General Chat requires a separately configured provider.
- For local frontend-only development, see [frontend setup](frontend/README.md). For backend commands, worker behavior and provider configuration, see [the backend guide](TrustGate-backend/README.md).

## Submission

- [Final system integration](docs/FINAL_SYSTEM_INTEGRATION_REPORT.md)
- [Final acceptance evidence](docs/FINAL_ACCEPTANCE_TEST_REPORT.md)
- [Submission readiness and open release gates](docs/FINAL_SUBMISSION_READINESS.md)
- [Independent scanner evaluation](docs/security/INDEPENDENT_SECURITY_EVALUATION.md)

Member 01 led security architecture and backend integration. Member 02 integrated the frontend and developed the Phishing and Behavioral model packages. Member 03 authored the recovered deterministic scanner coverage and established the 36-task evaluation roadmap. Member 04 integrated the private model deployment, Vault infrastructure and Threat Intelligence.
