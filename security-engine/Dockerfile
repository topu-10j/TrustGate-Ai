FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

RUN pip install --no-cache-dir fastapi uvicorn scikit-learn pandas joblib pydantic

COPY inference_api.py .
COPY dlp/__init__.py dlp/dlp_service.py dlp/dlp_spans.py dlp/
COPY dlp/data/lexicon.json dlp/data/
COPY dlp/models/dlp_model.joblib dlp/models/
COPY dlp/models/doc_model.joblib dlp/models/

EXPOSE 8443

CMD ["uvicorn", "inference_api:app", "--host", "0.0.0.0", "--port", "8443", "--ssl-keyfile", "/run/model-tls/tls.key", "--ssl-certfile", "/run/model-tls/tls.crt"]
