FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS builder

WORKDIR /build
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --target /runtime/lib/python3.12/site-packages -r requirements.txt

FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app/member01_model:/runtime/lib/python3.12/site-packages
WORKDIR /app
RUN addgroup --system app && adduser --system --ingroup app app

COPY --from=builder /runtime /runtime
COPY inference_api.py .
COPY dlp/__init__.py dlp/dlp_service.py dlp/dlp_spans.py dlp/
COPY dlp/data/lexicon.json dlp/data/
COPY dlp/models/dlp_model.joblib dlp/models/
COPY dlp/models/doc_model.joblib dlp/models/
COPY member01_model/inference.py member01_model/model.py member01_model/quality_v2.py member01_model/quality_v3.py member01_model/quality_v4.py member01_model/
COPY member01_model/artifacts_v4/model.json member01_model/artifacts_v4/model.sha256 member01_model/artifacts_v4/metadata.json member01_model/artifacts_v4/
RUN chown -R app:app /app /runtime

USER app
EXPOSE 8443
CMD ["python", "-m", "uvicorn", "inference_api:app", "--host", "0.0.0.0", "--port", "8443", "--ssl-keyfile", "/run/model-tls/tls.key", "--ssl-certfile", "/run/model-tls/tls.crt"]
