# TrustGate AI - Slack Workspace Integration

## Architecture

Slack Workspace
  -> Read-only Bot API
  -> PostgreSQL Confidential Vault
  -> Malware Scanning
  -> Offline E5 Embeddings
  -> pgvector Retrieval
  -> RBAC and Document Scopes
  -> Security Scanner and Masked AI Response

## Slack Configuration

- Internal Slack application.
- Bot scope: channels:history.
- No user scopes.
- No write or delete permissions.
- Bot membership required in the selected channel.
- No event subscriptions.

## Implementation

- Real Slack conversations.history API.
- Secure interactive credential prompts.
- Message validation and duplicate prevention.
- Confidential classification by default.
- Pending-scan retrieval protection.
- Microsoft Defender scanning.
- 384-dimensional E5 embeddings.
- Semantic-first retrieval ranking above 0.78.
- Keyword retrieval fallback.
- Existing RBAC and document scopes preserved.
- Existing sensitive data masking preserved.

## Test Results

- Live Slack API: PASS.
- Initial message retrieval: 3/3.
- Database security checks: 4/4.
- Pre-scan API checks: 5/5.
- Vector verification: 6/6.
- Live RBAC checks: 15/15.
- Semantic paraphrase retrieval: PASS.
- Retrieval regression checks: 6/6.
- Sensitive data protection: 5/5.
- Automated backend tests: 107/107.

## Usage

npm run vault:slack-import -- CHANNEL_ID
npm run vault:scan

Use the approved database and embedding configuration.
Supply credentials through interactive prompts.

## Known Limitations

- Manual import only.
- Up to 15 recent messages per import.
- No historical pagination.
- No automatic synchronization of edits or deletions.
- Slack permissions are not continuously synchronized
  with TrustGate document permissions.
- Raw source content remains stored in the Vault.
- Existing scanner masking tested, not the new DLP model.
- Similarity threshold requires broader evaluation.
- Production deployment remains unverified.

## Security Requirements

Never commit Slack tokens or database passwords.
Import only authorized channels and approved data.
Do not release documents before successful scanning.
Custom DLP integration requires separate validation.