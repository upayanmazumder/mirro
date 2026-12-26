# syntax=docker/dockerfile:1
FROM python:3.14-slim@sha256:f184ac0582d6fbb935f7398493e0e2dc0a378afb0ee0ce9fe9cf42529e419f76 AS base
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PATH="/src/.venv/bin:$PATH"
# System packages and the user come first, so a source or lock change never reinstalls them.
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    rm -f /etc/apt/apt.conf.d/docker-clean \
    && apt-get update \
    && apt-get install -y --no-install-recommends graphviz \
    && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin worker \
    && mkdir -p /models \
    && chown 10001:10001 /models
COPY --from=ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f /uv /uvx /bin/
WORKDIR /src
COPY services/ai-worker/pyproject.toml services/ai-worker/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project
# The default embedding model ships in the image, so a cluster job never downloads it.
# The runtime cache at /models starts empty on every start. The layer sits before the source
# copy, so a source change does not download the model again.
ARG EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
RUN mkdir -p /opt/models/fastembed \
    && python -c "import sys; from fastembed import TextEmbedding; TextEmbedding(model_name=sys.argv[1], cache_dir='/opt/models/fastembed')" "$EMBEDDING_MODEL" \
    && printf '%s\n' "$EMBEDDING_MODEL" > /opt/models/fastembed/model-name \
    && chmod -R a+rX /opt/models
# The default Whisper model ships in the image for the same reason as the embedding model.
# It has its own layer, so changing one model does not download the other again.
ARG WHISPER_MODEL=base.en
RUN python -c "import sys; from faster_whisper import download_model; download_model(sys.argv[1], output_dir='/opt/models/whisper')" "$WHISPER_MODEL" \
    && printf '%s\n' "$WHISPER_MODEL" > /opt/models/whisper/model-name \
    && chmod -R a+rX /opt/models/whisper
COPY --chmod=u=rwX,go=rX services/ai-worker/src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev

FROM base AS dev
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen
EXPOSE 8082 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8082/health/live')"]
CMD ["uv", "run", "watchfiles", "python -m mirro_worker", "src"]

FROM base AS runtime
ENV MIRRO_MODEL_CACHE_DIR=/models \
    HF_HOME=/models/huggingface \
    XDG_CACHE_HOME=/models/cache
USER 10001:10001
EXPOSE 8082 9090
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=10 CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8082/health/live')"]
CMD ["python", "-m", "mirro_worker"]
