# API Documentation & UML
- **Backend:** Node.js (Port 3000)
- **Model API:** FastAPI (Port 8000) with `/predict/orchestrator` endpoint.
- **Database:** PostgreSQL with pgvector.
- UML Flow: User -> Nginx -> Backend -> Model API -> 5 Security Models -> Database.
