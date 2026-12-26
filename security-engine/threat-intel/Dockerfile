FROM python:3.12-alpine3.23

WORKDIR /app
RUN apk upgrade --no-cache
RUN addgroup --system app && adduser --system --ingroup app app

RUN pip install --no-cache-dir \
    'fastapi>=0.115.0' \
    'uvicorn>=0.30.0' \
    'pydantic>=2.7.0' \
    'psycopg2-binary>=2.9.9'

COPY service.py api.py schema.sql ./
RUN chown -R app:app /app

USER app
EXPOSE 8080

CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8080"]
