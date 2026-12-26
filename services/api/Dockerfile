# syntax=docker/dockerfile:1
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS base
WORKDIR /src
COPY services/api/go.mod services/api/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

FROM base AS dev
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build go install github.com/air-verse/air@v1.68.0
COPY services/api/ ./
EXPOSE 8080 8081 9090
CMD ["air", "-c", ".air.toml"]

FROM base AS build
COPY services/api/ ./
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/mirro-api ./cmd/mirro-api

FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab AS runtime
COPY --from=build /out/mirro-api /mirro-api
USER 65532:65532
EXPOSE 8080 8081 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD ["/mirro-api", "healthcheck"]
ENTRYPOINT ["/mirro-api"]
CMD ["serve"]
