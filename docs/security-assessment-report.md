# TrustGate-AI Security Assessment

Assessment date: 2026-12-04
Branch: `security/member3`
Assessment type: source-level review of security-critical paths and authorized
local regression testing. This is not a penetration test of a deployed service.

## Executive summary

The local Python, backend, and frontend suites pass. The security package
reports 100% statement coverage for its 302 statements. The app has meaningful
local controls for role-based document access, sessions, bounded inputs,
uploads, scanner failure handling, audit events, sensitive-data masking, and
provider boundaries.

The assessment found a confirmed sensitive-data gap: the existing detector
did not recognize context-labelled Bangladesh NID values. It was reproduced
with synthetic input, fixed with contextual matching, and verified through
Python and backend integration tests. Selected Bangla direct instructions and
Unicode obfuscation normalization were also added with regression coverage.

**Production readiness: NOT ESTABLISHED.** The scanner is heuristic, DLP model
work is owned by Member 04 and awaits their contract, and live
database/provider/deployment integrations were not verified in this run.
PostgreSQL-backed session and login-throttle state is now shared; demo and JSON
local-login modes intentionally remain process-local.

## Findings

| ID | Severity | Status | Finding and evidence | Remediation / residual |
|---|---|---|---|---|
| TG-01 | Medium | Fixed | Context-labelled NID-like values were not detected or masked by the previous sensitive-data patterns. A synthetic local repro returned `detected: false` and preserved the value. The tracked dataset also contains an ID-like sensitive example. | Added context-only matching for 10/13/17-digit values mapped to `OTHER_SENSITIVE_DATA`; covered positive, negative, metadata, masking, and backend provider-boundary cases. Commit `61324b794fa6e78620fe5e64817b6bc08b561eca`; integration tests in `56d0e644144da6b4fbccf731df87a3adac057c71`. This does not validate legal NID format or cover other countries. |
| TG-02 | Medium | Open limitation / Member 04 handoff | DLP dataset has only three rows, numeric labels without documented meaning, and no provenance or category-level annotations. Dataset/model/training/evaluation/API work is owned by Member 04. | Member 03 will wait for Member 04's actual implementation and contract, then validate integration only. The existing audit/split helper predates the ownership clarification and needs Member 04 review; no further DLP work will be added here. |
| TG-03 | Medium | Fixed for PostgreSQL mode | Session storage and login throttling were process-local, allowing per-instance state in a multi-instance deployment. | Added PostgreSQL-backed hashed-token sessions and atomic shared login throttling, wired into PostgreSQL mode; multi-instance behavior is tested with shared-store fixtures and SQL adapter tests. Commit `b7fc31594b55f3bc9b1ed84cc22d076f81a069c0`. Live PostgreSQL validation remains outstanding. Demo and JSON local-login modes remain process-local by design. |
| TG-04 | Medium | Not implemented | No threat-intelligence feed, SIEM destination, centralized incident pipeline, or approved account-suspension playbook is configured. | Choose providers/schema/retention/retry policies and human authorization before implementing. Automatic real-user suspension remains intentionally absent. |
| TG-05 | Low/Medium | Open limitation | Injection, jailbreak, and DLP are regex/heuristic signals; only selected Bangla phrases and Unicode compatibility/format-control obfuscation are covered. | Treat scans as one defense layer; evaluate against an approved representative corpus before changing policy. |
| TG-06 | Informational | Verified boundary | The modified frontend dependencies use React Router 7 and therefore impose its Node engine minimum. This environment ran Node 22; the frontend package and lockfile are intentionally left unstaged/unmodified by this work. | Validate the deployment's Node version before release. Both production dependency audits currently report zero vulnerabilities. |

## Controls observed and tested locally

- Account roles derive from stored account data, not caller-provided chat roles.
- Session cookies are HttpOnly and SameSite Strict; cross-origin login/logout,
  expiry, logout, and prior-session revocation have tests.
- Login attempts and concurrent operations are bounded within a process.
- PostgreSQL account/scope queries are parameterized in reviewed code and
  controlled tests.
- Document access checks include role/access tier, clean scan state, archive
  state, and account/document scope conditions.
- Upload handling enforces size, filename, content type, and file signature;
  extraction waits for an explicit scanner-clean result.
- Audit/provider error responses are sanitized in tested paths.
- Prompt questions, retrieved text, and provider output have masking tests;
  known retrieved prompt-injection content does not reach the provider.
- Both npm production dependency audits reported zero vulnerabilities.

## Scope and limitations

Fresh test evidence: Python **149 passed** and **302/302 statements covered**;
backend **74 passed** after the TG-02 fix; frontend **16 passed** and production build passed.
Detailed commands are in [testing results](security-testing-results.md).

No live PostgreSQL service, cloud AI provider, public network deployment,
reverse proxy, SIEM, threat feed, production browser, or antivirus service was
used in this run. Existing backend database/provider tests use local controlled
fixtures. No real credentials or raw sensitive values are included in this
report. Formal regulatory compliance and production readiness are not claimed.
