FROM golang:1.27.5-trixie@sha256:9e90ede802d84ae4c908cea5ebd9751386bd5c925d94e51c45b38844341e4e50 AS gosu-builder

ARG GOSU_VERSION=1.20
ARG GOSU_SHA256=207a2045e890d3ca3326027c5f585733085960b401a49dbc00e3bb628c054cf8
ARG TARGETARCH=amd64

ENV CGO_ENABLED=0 GOOS=linux GOARCH=${TARGETARCH}
WORKDIR /src
RUN set -eux; \
    curl -fsSL -o gosu.tar.gz "https://github.com/tianon/gosu/archive/refs/tags/${GOSU_VERSION}.tar.gz"; \
    echo "${GOSU_SHA256}  gosu.tar.gz" | sha256sum -c -; \
    tar -xzf gosu.tar.gz --strip-components=1; \
    go build -v -trimpath -ldflags '-d -w' -o /out/gosu .

FROM postgres:16-alpine3.23@sha256:9cd3f3bf488bc5b8baa92709d87b7dfd903e6f479bddc87052ffc34adcedfa06 AS pgvector-builder

RUN apk add --no-cache --virtual .pgvector-build-deps build-base git
RUN git clone --filter=blob:none --no-checkout https://github.com/pgvector/pgvector.git /src/pgvector \
 && git -C /src/pgvector checkout --detach 5ffa949c3f286ec8fe3b37ec4c17dd24d2522afc \
 && test "$(git -C /src/pgvector rev-parse HEAD)" = 5ffa949c3f286ec8fe3b37ec4c17dd24d2522afc \
 && make -C /src/pgvector with_llvm=no \
 && make -C /src/pgvector with_llvm=no install

FROM postgres:16-alpine3.23@sha256:9cd3f3bf488bc5b8baa92709d87b7dfd903e6f479bddc87052ffc34adcedfa06

RUN apk upgrade --no-cache
COPY --from=gosu-builder --chmod=0755 /out/gosu /usr/local/bin/gosu
COPY --from=pgvector-builder /usr/local/lib/postgresql/vector.so /usr/local/lib/postgresql/vector.so
COPY --from=pgvector-builder /usr/local/share/postgresql/extension/vector* /usr/local/share/postgresql/extension/

RUN gosu --version \
 && gosu nobody true \
 && test -f /usr/local/share/postgresql/extension/vector.control \
 && postgres --version
