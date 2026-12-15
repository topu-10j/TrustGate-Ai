# MASTER CONTINUATION PROMPT — ROOTx / TrustGate AI — Member 02

Continue the Member 02 project from the current extracted `TrustGate-Ai/` folder and follow `MEMBER02_MASTER_PROMPT(1).md` and `MEMBER02_PROJECT_STRUCTURE.md`. Explain progress in Bengali; keep code and technical documentation in English.

## Do not rebuild completed work
- Tasks 10–13 (Phishing Detection AI) and 14–17 (Behavioral Threat Detection AI) are retained as completed. Their independent model test suites each passed 5/5, and the shared model contract validator passed 14/14. Datasets and evaluation are synthetic; do not claim real-world performance.
- Task 02 contract fixture/mock API is complete and opt-in for development only.
- Previously implemented UI integrations and security hardening are listed in `MEMBER02_TASK_STATUS.md` and `MEMBER02_HANDOFF.md`; inspect before changing any code.

## Ownership boundaries
- Member 02 owns `frontend/`, `ai-models/phishing-detection/`, `ai-models/behavioral-threat-detection/`, `docs/member02/`, and `scripts/member02/`.
- Do not modify `security-engine/`, `contracts/`, or `docs/shared-api-contract.md` without explicit approval from their owners. The user explicitly requested local integration of Member 01's existing `feat/general-chat` backend implementation; only that existing branch behavior was ported into this WIP. Do not change unrelated backend behavior or push it to GitHub.
- Do not invent endpoints. Contract v1.0 does not define conversation CRUD, user/role CRUD, tenant/workspace membership, MFA challenge/recovery, or browser-facing five-model orchestration.

## Current verified test evidence
- Frontend `npm test`: 44/44 passed, including General Chat mode, warning and error-handling regression tests.
- General Chat + Gemini adapter suites: 16/16 passed; full backend suite: 70/73 because `pg` and `busboy` are locked but could not be installed due registry DNS.
- `python contracts/check_contracts.py`: 14/14 passed.
- Phishing model tests: 5/5 passed when run from its project directory.
- Behavioral model tests: 5/5 passed when run from its project directory.
- JS/JSX parser check: 46 files, zero syntax parse errors (parser-only).
- Offline npm installs fail because the cache lacks `yallist@3.1.1` and `xtend@4.0.2`, and registry DNS is unavailable. `vite build` remains blocked (`vite: not found`). General Chat + Gemini adapter suites are 16/16; full backend tests are 70/73 because `pg` and `busboy` are locked but could not be installed due registry DNS. Browser E2E, mobile/keyboard audit, and full extracted-ZIP acceptance are not complete.

## Immediate next actions
1. Use `docs/member02/GITHUB_AUDIT.md` for verified remote refs. Obtain a local clone or an archive containing `.git` to inspect the local branch/index/uncommitted changes; obtain `TrustGate_AI_Final_Work_Distribution.md`, which is missing from the supplied ZIP and observed main tree.
2. Obtain the missing `TrustGate_AI_Final_Work_Distribution.md`.
3. General Chat is integrated into this local WIP from `feat/general-chat` (`e95eb46`). The local `.env.example` enables the selector; production stays disabled until the mode-aware backend is deployed and a Gemini/OpenAI provider is configured. Observed main remains unchanged and still lacks this route behavior.
4. Request approved backend contracts for Task 05 history, Task 07 user/role CRUD, Task 08 tenant/workspace, Task 09 MFA, and Tasks 18–21/29 browser-safe model orchestration. Keep those tasks BLOCKED/PARTIAL until the API is approved and tested.
5. Restore npm registry access and run `scripts/member02/run_frontend_checks.ps1`, then `scripts/member02/verify_member02_delivery.ps1`.
6. Restore npm dependencies, build the Vite app, then run browser E2E at desktop and mobile sizes against test fixtures and the approved live backend. Do not treat mock mode as production.
7. Conduct actual user validation with participants, record the demo video, update reports, and only then run `scripts/member02/package_member02.ps1` to produce a clean, freshly extracted and fully verified ZIP.

Never push or create a PR unless the user explicitly authorizes it. Never claim 100% completion until all 33 tasks have verifiable evidence and external dependencies are resolved.
