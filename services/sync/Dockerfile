FROM rust:1.97-bookworm@sha256:0e2bcaef56d041a486784e54104a81aebe0da44bd03019bd70bc0401e42e4a97 AS toolchain
WORKDIR /src

FROM toolchain AS dev
RUN cargo install --locked watchexec-cli --version 2.9.1
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY proto ./proto
COPY services/sync ./services/sync
COPY tools/loadgen ./tools/loadgen
EXPOSE 8080 50051 9090
CMD ["watchexec", "-r", "-e", "rs,toml", "--", "cargo", "run", "--locked", "-p", "mirro-sync"]

FROM toolchain AS build
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY proto ./proto
COPY services/sync ./services/sync
COPY tools/loadgen ./tools/loadgen
RUN cargo build --locked --release -p mirro-sync

FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f AS runtime
COPY --from=build /src/target/release/mirro-sync /mirro-sync
USER 65532:65532
EXPOSE 8080 50051 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD ["/mirro-sync", "health"]
ENTRYPOINT ["/mirro-sync"]
