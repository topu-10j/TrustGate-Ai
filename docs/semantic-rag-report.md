# Semantic RAG Implementation Report

## Architecture
- Multilingual E5 Small, restricted to English search by policy.
- 384-dimensional local embeddings.
- PostgreSQL 18 with pgvector 0.8.7.
- Hybrid keyword and cosine similarity retrieval.
- Experimental similarity threshold: 0.78.
- Offline Docker inference with network disabled.
- Microsoft Defender document scanning.
- Server-side RBAC and document scope enforcement.

## Verified Test Environment
- Docker image: trustgate-e5:local
- Model cache: trustgate-e5-cache
- Database container: trustgate-rag-db
- Database: trustgate_rag
- Database port: 55432
- Backend port: 3001

## Runtime Configuration
PGHOST=127.0.0.1
PGPORT=55432
PGDATABASE=trustgate_rag
PGUSER=trustgate_app
PORT=3001
TRUSTGATE_VECTOR_RAG=1
TRUSTGATE_EMBEDDING_RUNTIME=docker

Start backend:
npm run start:integrated-local

For document indexing, use the same database and embedding
configuration with TRUSTGATE_VAULT_SCANNER=defender.
Run npm run vault:scan from Administrator PowerShell.

## Verified Results
- Backend automated tests: 104/104 passed.
- Final live checks: 7/7 passed.
- Offline embedding inference: passed.
- Document scanning and indexing: passed.
- English semantic retrieval: passed.
- Intern confidential access protection: passed.
- Bengali and common Banglish rejection: passed.
- Unrelated query rejection: passed for tested examples.
- Scope granting and revocation: passed.

## Frontend API
POST /api/chat
Request: {"message":"Do employees get free breakfast?","mode":"enterprise"}

Unsupported language:
HTTP 400
Code: LANGUAGE_NOT_SUPPORTED

## Limitations
- Language filtering is heuristic, not comprehensive.
- Similarity threshold needs broader dataset validation.
- Docker adapter is intended for local development.
- Existing documents may require embedding backfill.
- Production deployment and performance remain unverified.
- No real credentials are included.