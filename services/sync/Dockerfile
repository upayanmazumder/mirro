# syntax=docker/dockerfile:1
FROM rust:1.97-bookworm@sha256:0e2bcaef56d041a486784e54104a81aebe0da44bd03019bd70bc0401e42e4a97 AS toolchain
WORKDIR /src

FROM toolchain AS dev
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    cargo install --locked watchexec-cli --version 2.9.1
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY proto ./proto
COPY services/sync ./services/sync
COPY tools/loadgen ./tools/loadgen
EXPOSE 8080 50051 9090
CMD ["watchexec", "-r", "-e", "rs,toml", "--", "cargo", "run", "--locked", "-p", "mirro-sync"]

# cargo-chef splits the build in two. The recipe holds only the manifests and the lock file, so the
# dependency layer stays cached until a dependency changes. A source change rebuilds mirro-sync alone.
FROM toolchain AS chef
COPY --from=lukemathwalker/cargo-chef:0.1.78-rust-1.97-bookworm@sha256:63489cf2f47e819b82f9bcb97787b18a186d4381e4f112432246cf31e179206f /usr/local/cargo/bin/cargo-chef /usr/local/cargo/bin/cargo-chef

FROM chef AS planner
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY services/sync ./services/sync
COPY tools/loadgen ./tools/loadgen
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS build
COPY --from=planner /src/recipe.json recipe.json
# The pinned toolchain installs inside the cached dependency layer, not on every source change.
COPY rust-toolchain.toml ./
# build.rs compiles the protobuf contract, so the dependency step needs it too.
COPY proto ./proto
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    cargo chef cook --locked --release -p mirro-sync --recipe-path recipe.json
COPY Cargo.toml Cargo.lock ./
COPY services/sync ./services/sync
COPY tools/loadgen ./tools/loadgen
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    cargo build --locked --release -p mirro-sync

FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f AS runtime
COPY --from=build /src/target/release/mirro-sync /mirro-sync
USER 65532:65532
EXPOSE 8080 50051 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD ["/mirro-sync", "health"]
ENTRYPOINT ["/mirro-sync"]
