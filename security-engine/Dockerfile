FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app/member01_model
WORKDIR /app
RUN addgroup --system app && adduser --system --ingroup app app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY inference_api.py .
COPY dlp/__init__.py dlp/dlp_service.py dlp/dlp_spans.py dlp/
COPY dlp/data/lexicon.json dlp/data/
COPY dlp/models/dlp_model.joblib dlp/models/
COPY dlp/models/doc_model.joblib dlp/models/
COPY member01_model/inference.py member01_model/model.py member01_model/quality_v2.py member01_model/quality_v3.py member01_model/quality_v4.py member01_model/
COPY member01_model/artifacts_v4/model.json member01_model/artifacts_v4/model.sha256 member01_model/artifacts_v4/metadata.json member01_model/artifacts_v4/
RUN chown -R app:app /app

USER app
EXPOSE 8443

CMD ["uvicorn", "inference_api:app", "--host", "0.0.0.0", "--port", "8443", "--ssl-keyfile", "/run/model-tls/tls.key", "--ssl-certfile", "/run/model-tls/tls.crt"]
