FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

WORKDIR /app
RUN apt-get update && apt-get upgrade -y && apt-get clean && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir \
    'fastapi>=0.115.0' \
    'uvicorn>=0.30.0' \
    'pydantic>=2.7.0' \
    'psycopg2-binary>=2.9.9'

COPY service.py api.py schema.sql ./

EXPOSE 8080

CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8080"]
