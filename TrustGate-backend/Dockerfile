FROM node:22-bookworm-slim

ARG WITH_EMBEDDINGS=0

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv clamav \
 && rm -rf /var/lib/apt/lists/* \
 && freshclam

WORKDIR /app

COPY security-engine/requirements-vault.txt security-engine/requirements-embeddings.txt /tmp/
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-vault.txt \
 && if [ "$WITH_EMBEDDINGS" = "1" ]; then /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-embeddings.txt; fi

COPY TrustGate-backend/package.json TrustGate-backend/package-lock.json /app/TrustGate-backend/
RUN cd /app/TrustGate-backend && npm ci --omit=dev

COPY TrustGate-backend /app/TrustGate-backend
COPY security-engine /app/security-engine
RUN chown -R node:node /app

WORKDIR /app/TrustGate-backend
USER node
EXPOSE 3000
CMD ["node", "src/index.js", "--postgres", "--integrated"]