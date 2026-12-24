ARG WITH_EMBEDDINGS=0

FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS python-runtime

ARG WITH_EMBEDDINGS=0
COPY security-engine/requirements-vault.txt security-engine/requirements-embeddings.txt /tmp/
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-vault.txt \
 && if [ "$WITH_EMBEDDINGS" = "1" ]; then /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-embeddings.txt; fi

FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS node-runtime-builder

WORKDIR /build
COPY TrustGate-backend/package.json TrustGate-backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6

RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends clamav \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=python-runtime /opt/venv /opt/venv
COPY --from=node-runtime-builder /build/node_modules /app/TrustGate-backend/node_modules
COPY TrustGate-backend/package.json TrustGate-backend/package-lock.json /app/TrustGate-backend/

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
