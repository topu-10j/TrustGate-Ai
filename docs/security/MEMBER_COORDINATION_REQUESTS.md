# Member Coordination Requests

No credentials are included in these requests. Share credentials only through
the approved secret-management channel, never in chat, source control, or
ordinary handover documents.

## Member 01 — Integration and injection/jailbreak V4

> Please confirm the approved production owner and Contract 1.0 integration
> path for the `injection_jailbreak` V4 model. Provide the exact release version
> and independently trusted SHA-256 digest, benchmark/evaluation report,
> endpoint and supported stages, startup instructions, and behavior for
> timeout, unavailable artifact, malformed response, and REVIEW. Please also
> confirm scanner subprocess credential isolation and how the team should
> verify model-key rotation without sharing key values. Finally, confirm the
> current upload-to-pending, antivirus, model-review, indexing, rejection, and
> cleanup flow.

## Member 02 — Phishing and behavioral models

> Please confirm whether Member 02 owns `phishing` and `behavioral`. The task
> assignment names Member 02, while Member 01's final test report names Member
> 03; please resolve that ownership conflict. For each model, provide its
> implementation/artifact, exact version, checksum, benchmark, Contract 1.0
> endpoint and supported stages, startup instructions, input/output
> limitations, and timeout/unavailable/malformed-response behavior. Please
> confirm whether each endpoint uses a separately managed credential and the
> approved credential-rotation procedure (do not send any secret values).

## Member 04 — DLP and Document/RAG

> Please provide the approved Contract 1.0 endpoints or reviewed bridge for
> DLP and Document/RAG, including exact versions, independently verifiable
> artifact checksums, benchmark/evaluation evidence, supported stages, startup
> instructions, and timeout/unavailable/malformed-response behavior. Confirm
> DLP returns valid half-open Unicode code-point spans and that mandatory
> failures do not release text or index documents. Please confirm per-service
> credential ownership and rotation procedure without sharing secret values.
> Also provide the upload lifecycle details: pending state, antivirus ordering,
> model review, indexing, rejection, archival/deletion, and temporary-file
> cleanup.
