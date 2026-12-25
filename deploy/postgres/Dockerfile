# Candidate hardened PostgreSQL 16 + pgvector image (Debian 13 Trixie).
# Rebuilds gosu 1.20 with Go 1.27.5 to resolve CVE-2025-68121 and all bundled
# Go stdlib CVEs, and applies available Debian Trixie security updates.
#
# Note: CVE-2026-6653 (libxml2 2.12.7+dfsg+really2.9.14-2.1+deb13u3) has no
# upstream Debian Trixie or Bookworm fix at build time and is NOT suppressed.

FROM golang:1.27.5-trixie@sha256:9e90ede802d84ae4c908cea5ebd9751386bd5c925d94e51c45b38844341e4e50 AS gosu-builder

ARG GOSU_VERSION=1.20
ARG GOSU_SHA256=207a2045e890d3ca3326027c5f585733085960b401a49dbc00e3bb628c054cf8
ARG TARGETARCH=amd64

ENV CGO_ENABLED=0 \
    GOOS=linux \
    GOARCH=${TARGETARCH}

WORKDIR /src
RUN set -eux; \
    curl -fsSL -o gosu.tar.gz "https://github.com/tianon/gosu/archive/refs/tags/${GOSU_VERSION}.tar.gz"; \
    echo "${GOSU_SHA256}  gosu.tar.gz" | sha256sum -c -; \
    tar -xzf gosu.tar.gz --strip-components=1; \
    go build -v -trimpath -ldflags '-d -w' -o /out/gosu .; \
    /out/gosu --version; \
    /out/gosu nobody id

FROM pgvector/pgvector:pg16@sha256:e6d8e5e37ceb25639628e11ca011b90ff6f2b7beb9c2698b2575f3b0038a4c30

RUN set -eux; \
    apt-get update; \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends; \
    rm -rf /var/lib/apt/lists/*

COPY --from=gosu-builder --chmod=0755 /out/gosu /usr/local/bin/gosu

RUN gosu --version && gosu nobody true
