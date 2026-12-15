# User Validation Protocol — Member 02 Frontend

## Purpose

Collect actual user feedback on usability and workflow without presenting assumptions as observations. This protocol is a plan; no user validation session has yet been completed.

## Preconditions

- Run the frontend against the approved backend and session configuration.
- Use test accounts and synthetic/non-sensitive documents only.
- Use the test-only fixture mode only in development and label all fixture output.
- Confirm backend endpoints and permissions before testing privileged actions.

## Test scenarios

1. Login, session restoration, and logout for Intern, Employee, and Admin test accounts.
2. Navigate all existing routes; verify role-gated routes are denied by the backend and frontend.
3. Secure Chat: enterprise default, mode switching, 500-character limit, source citations, warning/error state, retry, reset.
4. Phishing scanner: submit benign and synthetic suspicious URLs/messages; verify source mode and contract fields.
5. Behavioral analyzer: submit synthetic 5-minute counters; verify response fields and fixture/local mode label.
6. Five-model status: confirm unknown/unavailable models are not shown as healthy.
7. Alerts: disconnect/reconnect the SSE stream; verify status and no duplicate alerts.
8. Incidents: cancel confirmation, confirm acknowledgement/resolution, and verify server response before success feedback.
9. Analytics and Firewall Logs: filter by date, role, and decision; verify exports match filtered rows.
10. Admin Vault and Documents: keyboard operation, Escape-close dialogs, accessible search, safe upload validation.
11. Responsive checks at 360px, 768px, 1024px, and desktop width.
12. Keyboard-only navigation, focus visibility, screen-reader labels, and contrast review.

## Feedback record template

| Field | Record |
|---|---|
| Date / tester | Not collected |
| Role / test account type | Not collected |
| Browser / viewport | Not collected |
| Scenario | Not collected |
| Observed behavior | Not collected |
| User's direct feedback (quote or paraphrase) | Not collected |
| Severity / reproducibility | Not collected |
| Follow-up action | Not collected |

Do not fill this table with assumed feedback. Update only after a real session.
