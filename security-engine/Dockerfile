FROM ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/member01_model \
    PATH="/opt/venv/bin:$PATH"
WORKDIR /app

RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends python3 python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system app && useradd --system --gid app --no-create-home --shell /usr/sbin/nologin app

COPY requirements.txt .
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt \
 && /opt/venv/bin/pip uninstall -y pip \
 && apt-get purge -y --auto-remove python3-venv python3-pip-whl python3-setuptools-whl \
 && rm -rf /var/lib/apt/lists/*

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
