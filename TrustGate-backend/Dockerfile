FROM node:22-alpine3.23@sha256:6868d4695b947ee120bffaa463fecd68cde370d7bfec92955e7c8ac576b4f475

ARG WITH_EMBEDDINGS=0

RUN apk upgrade --no-cache \
 && apk add --no-cache python3 py3-pip clamav clamav-scanner

WORKDIR /app

COPY security-engine/requirements-vault.txt security-engine/requirements-embeddings.txt /tmp/
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-vault.txt \
 && if [ "$WITH_EMBEDDINGS" = "1" ]; then /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements-embeddings.txt; fi

COPY TrustGate-backend/package.json TrustGate-backend/package-lock.json /app/TrustGate-backend/
RUN cd /app/TrustGate-backend && npm ci --omit=dev

# npm is only needed in the build step; the runtime uses node directly.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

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
