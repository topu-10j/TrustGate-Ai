FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

ARG WITH_EMBEDDINGS=0

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv clamav \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY security-engine/requirements-vault.txt security-engine/requirements-embeddings.txt /tmp/
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-vault.txt \
 && if [ "$WITH_EMBEDDINGS" = "1" ]; then /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-embeddings.txt; fi

COPY TrustGate-backend/package.json TrustGate-backend/package-lock.json /app/TrustGate-backend/
RUN cd /app/TrustGate-backend && npm ci --omit=dev

COPY TrustGate-backend/src/*.js /app/TrustGate-backend/src/
COPY TrustGate-backend/scripts/*.js /app/TrustGate-backend/scripts/
COPY TrustGate-backend/data/company.json /app/TrustGate-backend/data/
COPY security-engine/scan_cli.py security-engine/extract_vault.py security-engine/embed_vault.py /app/security-engine/
COPY security-engine/security/*.py /app/security-engine/security/
RUN chown -R node:node /app

WORKDIR /app/TrustGate-backend
USER node
EXPOSE 3000
CMD ["node", "src/index.js", "--postgres", "--integrated"]
