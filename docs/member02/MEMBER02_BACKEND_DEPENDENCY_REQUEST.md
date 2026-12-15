> **SUPERSEDED REQUEST:** This earlier request predates Member 01's `feat/final-integration` OpenAPI 3.1 handover. Do not use its missing-endpoint list as current. Use `MEMBER02_FINAL_INTEGRATION_REPORT_2026-12-14.md` for the remaining live database/model/staging dependencies.

# Member 02 — Backend Dependency Request for Final Acceptance

**Audience:** Member 01 / backend owner  
**Purpose:** Close the contract/API gaps preventing Member 02 Tasks 04, 05, 07–09, 18–21, and 29 from reaching verified completion.  
**Important:** This document records required capabilities, not new endpoint definitions. Member 02 will not invent route names, request fields, response fields, or authorization rules. The backend owner must publish and approve the contract first.

## 1. General / Enterprise Chat (Task 04)

- Confirm whether `feat/general-chat` at `e95eb46...` is approved for merge/deployment.
- Publish the approved request/response/error contract for `POST /api/chat` with optional `mode`.
- Confirm the deployed backend requires integrated login/provider configuration for General mode.
- Confirm input and output scanner enforcement, audit behavior, no workspace-document retrieval/citations in General mode, and expected `GENERAL_CHAT_UNAVAILABLE`, `INVALID_CHAT_MODE`, `ANSWER_UNAVAILABLE`, and `ANSWER_BLOCKED` behavior.
- General Chat is integrated in the local WIP from `feat/general-chat`; production remains disabled until the backend revision is deployed and provider configuration is verified.

## 2. Persistent Chat History (Task 05)

Please publish the supported conversation lifecycle and authorization contract, including:
- create/list/read/update/archive or delete semantics, if supported;
- conversation and message identifiers, pagination, ordering, timestamps, and retention;
- server-side ownership checks and tenant/workspace scoping;
- behavior when a session expires or a user loses access;
- safe error responses and concurrency/idempotency rules.

## 3. User / Role Management (Task 07)

Existing account-scope APIs do not provide user or role CRUD. Please publish:
- supported user list/detail/create/update/disable operations;
- allowed role values and role assignment policy;
- server-enforced Admin-only authorization and audit events;
- pagination, validation, conflict, and deletion/deactivation semantics.

## 4. Multi-Tenant Workspace (Task 08)

Please publish:
- tenant/workspace identifiers and membership model;
- active workspace selection and session binding rules;
- membership roles, invite/join/leave/remove semantics;
- tenant-isolation guarantees for chat, documents, audit, incidents, and model requests;
- cross-tenant denial behavior and audit requirements.

## 5. MFA (Task 09)

Please publish the supported MFA lifecycle:
- enrollment and challenge creation;
- OTP/TOTP verification and rate limits;
- recovery code generation, one-time use, rotation, and revocation;
- login/session behavior before and after MFA completion;
- lockout, resend, expiry, and error responses.

## 6. Browser-safe Model Orchestration (Tasks 18–21, 29)

Member 02 Phishing and Behavioral services expose internal `/health` and `/v1/predict`; these are not public browser APIs. Please publish an authenticated backend proxy/orchestrator contract covering:
- status/health aggregation for all five model services;
- model-specific request routing and per-model response validation;
- partial outage/timeout behavior and per-model availability states;
- model result identity, version, latency, risk score, findings, and error fields;
- combined-risk policy using the maximum applicable score and shared risk bands;
- audit and access-control behavior, request correlation IDs, and rate limits;
- prevention of direct browser access to private model services.

## 7. Acceptance evidence requested

For each approved API addition, please provide:
- contract version and owning branch/commit;
- backend automated tests for authorization, validation, errors, and tenant isolation;
- deployed/test environment base URL and safe test account instructions (never share real passwords or secrets in this document);
- confirmation that the contract is approved for frontend integration.

Once the approved contract is available, Member 02 will update API mapping and fixtures, implement the UI integration, add regression tests, and run browser/live integration checks. Until then, affected tasks remain PARTIAL or BLOCKED rather than being marked complete with mocks.
