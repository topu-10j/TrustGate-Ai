# Human-Approved Incident Response Playbook

This is a proposed operator workflow, not evidence that every step has been
operationally rehearsed. No account suspension or destructive action is
automated from a model score.

1. **Detect and preserve:** record the sanitized incident ID, tenant, time,
   source event/correlation ID, model stage, and safe finding category. Do not
   copy raw prompts, credentials, document content, or MFA data into the
   incident record.
2. **Triage:** an authorized operator checks the originating request, audit
   trail, model/service health, tenant scope, and whether the alert is a
   deterministic denial, advisory signal, or unavailable mandatory service.
3. **Contain with approval:** apply the least disruptive human-approved
   control, such as temporarily disabling a compromised credential through
   its owner, pausing a document from release, or revoking a specific session.
   Never auto-suspend an account from a model score.
4. **Escalate:** notify the security owner and tenant Admin through approved
   channels. Suspected credential exposure uses the provider's rotation
   procedure; do not put replacement secrets in tickets or logs.
5. **Resolve:** validate the corrected service/configuration with synthetic
   probes, restore only the minimum required access, and record operator,
   reason, and timestamps.
6. **Close and learn:** retain sanitized evidence under the approved retention
   policy, document root cause and follow-up owner, and review false-positive
   and false-negative behavior without exporting private prompts.

Backend API route, alert-stream, acknowledgement, cooldown, and audit evidence
is summarized in Member 01's acceptance report. This playbook itself has not
been exercised as an incident simulation.
