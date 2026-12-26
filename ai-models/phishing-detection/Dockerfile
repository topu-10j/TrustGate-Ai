FROM python:3.12-alpine3.23

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PHISHING_API_HOST=0.0.0.0 \
    PHISHING_API_PORT=8001 \
    PHISHING_MODEL_ARTIFACT_DIR=/opt/model/artifacts \
    TRUSTGATE_CONTRACTS_DIR=/opt/contracts \
    PYTHONPATH=/opt/model/src

WORKDIR /opt/model
RUN apk upgrade --no-cache \
 && apk add --no-cache su-exec
RUN addgroup --system app && adduser --system --ingroup app app
RUN pip install --no-cache-dir \
    'fastapi>=0.115.0' \
    'jsonschema>=4.23.0' \
    'numpy>=2.0.0' \
    'pyyaml>=6.0.1' \
    'uvicorn>=0.30.0' \
 && pip uninstall -y pip
COPY ai-models/phishing-detection/src/ /opt/model/src/
COPY ai-models/phishing-detection/artifacts/ /opt/model/artifacts/
COPY ai-models/phishing-detection/scripts/run_api.py /opt/model/scripts/run_api.py
COPY contracts/ /opt/contracts/
RUN chown -R app:app /opt/model /opt/contracts
USER app
EXPOSE 8001
HEALTHCHECK --interval=15s --timeout=5s --retries=5 --start-period=20s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3)"
CMD ["python", "scripts/run_api.py"]
