# Configuration

This page lists runtime variables and their defaults.
Change `catalog/config.yaml` and run `make gen`.
Production secrets stay in the cluster repository.

The chart merges `values*.yaml` config overrides over generated defaults.
It reads secrets from the existing Secret named by `secrets.existingSecret`.
It does not render secret values.
Each workload reads only the secrets whose Services column names its service.
Base64-encode PEM keys on one line before setting them.

| Variable                                 | Services             | Secret | Development default      | Production default               | Purpose                                                                                                         |
| ---------------------------------------- | -------------------- | ------ | ------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `MIRRO_ENV`                              | api, sync, ai-worker | false  | `development`            | `production`                     | Runtime environment: development or production.                                                                 |
| `MIRRO_LOG_LEVEL`                        | api, sync, ai-worker | false  | `info`                   | `info`                           | Minimum structured log level.                                                                                   |
| `OTEL_EXPORTER_OTLP_ENDPOINT`            | api, sync, ai-worker | false  | ``                       | ``                               | Optional OpenTelemetry OTLP endpoint.                                                                           |
| `MIRRO_DATABASE_URL`                     | api, sync            | true   | ``                       | ``                               | Postgres connection URL.                                                                                        |
| `MIRRO_VALKEY_URL`                       | api, sync, ai-worker | true   | `redis://valkey:6379`    | `redis://valkey:6379`            | Valkey connection URL.                                                                                          |
| `POSTGRES_USER`                          | postgres             | false  | `mirro`                  | `mirro`                          | Postgres application user.                                                                                      |
| `POSTGRES_DB`                            | postgres             | false  | `mirro`                  | `mirro`                          | Postgres application database.                                                                                  |
| `POSTGRES_PASSWORD`                      | postgres             | true   | ``                       | ``                               | Postgres password.                                                                                              |
| `MIRRO_HTTP_ADDR`                        | api                  | false  | `:8080`                  | `:8080`                          | Public API listen address.                                                                                      |
| `MIRRO_INTERNAL_ADDR`                    | api                  | false  | `:8081`                  | `:8081`                          | Internal API listen address.                                                                                    |
| `MIRRO_PUBLIC_URL`                       | api                  | false  | `http://localhost:5173`  | `https://mirro.upayan.dev`       | Web application origin.                                                                                         |
| `MIRRO_SYNC_PUBLIC_URL`                  | api                  | false  | `ws://localhost:8090`    | `wss://sync-mirro.upayan.dev`    | Public WebSocket base URL.                                                                                      |
| `MIRRO_API_PUBLIC_URL`                   | api                  | false  | `http://localhost:5173`  | `https://api-mirro.upayan.dev`   | Public API base URL for browsers.                                                                               |
| `MIRRO_ALLOWED_ORIGIN_PATTERN`           | api, sync            | false  | ``                       | ``                               | Optional anchored preview origin regex.                                                                         |
| `MIRRO_ALLOWED_ORIGINS`                  | api, sync            | false  | `http://localhost:5173`  | `https://mirro.upayan.dev`       | Comma-separated exact allowed origins.                                                                          |
| `MIRRO_CLIENT_IP_HEADER`                 | api                  | false  | ``                       | `CF-Connecting-IP`               | Header that holds the client address. The API reads it only from a private peer. Empty uses the socket address. |
| `MIRRO_METRICS_ADDR`                     | api, sync, ai-worker | false  | `:9090`                  | `:9090`                          | Prometheus listen address.                                                                                      |
| `MIRRO_SYNC_GRPC_ADDR`                   | api, ai-worker       | false  | `sync:50051`             | `sync:50051`                     | BoardSync gRPC address.                                                                                         |
| `MIRRO_REALTIME_TICKET_SECRET`           | api, sync            | true   | ``                       | ``                               | Shared HS256 realtime ticket signing secret.                                                                    |
| `MIRRO_INTERNAL_TOKEN`                   | api, ai-worker       | true   | ``                       | ``                               | Worker internal API bearer secret.                                                                              |
| `MIRRO_GITHUB_CLIENT_ID`                 | api                  | true   | ``                       | ``                               | Optional GitHub OAuth client identifier.                                                                        |
| `MIRRO_GITHUB_CLIENT_SECRET`             | api                  | true   | ``                       | ``                               | Optional GitHub OAuth client secret.                                                                            |
| `MIRRO_GOOGLE_CLIENT_ID`                 | api                  | true   | ``                       | ``                               | Optional Google OAuth client identifier.                                                                        |
| `MIRRO_GOOGLE_CLIENT_SECRET`             | api                  | true   | ``                       | ``                               | Optional Google OAuth client secret.                                                                            |
| `MIRRO_DEMO_PASSWORD`                    | api                  | true   | ``                       | ``                               | Password for demo users.                                                                                        |
| `MIRRO_CURSOR_KEY`                       | api                  | true   | ``                       | ``                               | HMAC-SHA256 cursor signing secret.                                                                              |
| `MIRRO_ACCESS_TOKEN_KEY`                 | api                  | true   | ``                       | ``                               | Base64-encoded Ed25519 private-key PEM on one line.                                                             |
| `MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY` | api                  | true   | ``                       | ``                               | Optional base64-encoded previous Ed25519 public-key PEM on one line.                                            |
| `MIRRO_VAPID_PRIVATE_KEY`                | api                  | true   | ``                       | ``                               | Optional base64-encoded P-256 private-key PEM on one line. Web Push stays off without it.                       |
| `MIRRO_ACCESS_TOKEN_TTL`                 | api                  | false  | `10m`                    | `10m`                            | Access token lifetime. E2E uses 5s.                                                                             |
| `MIRRO_REFRESH_TOKEN_TTL`                | api                  | false  | `720h`                   | `720h`                           | Sliding refresh token lifetime.                                                                                 |
| `MIRRO_EVAL_HOOKS_ENABLED`               | api                  | false  | `false`                  | `true`                           | Enable evaluator session routes.                                                                                |
| `MIRRO_SEED_DEMO`                        | api                  | false  | `false`                  | `true`                           | Enable idempotent demo seeding.                                                                                 |
| `MIRRO_WS_ADDR`                          | sync                 | false  | `:8080`                  | `:8080`                          | WebSocket listen address.                                                                                       |
| `MIRRO_GRPC_ADDR`                        | sync                 | false  | `:50051`                 | `:50051`                         | BoardSync gRPC listen address.                                                                                  |
| `MIRRO_INSTANCE_ID`                      | sync                 | false  | `sync-a`                 | `sync-a`                         | Unique instance identifier.                                                                                     |
| `MIRRO_API_INTERNAL_URL`                 | ai-worker            | false  | `http://api:8081`        | `http://api:8081`                | Internal control-plane URL.                                                                                     |
| `MIRRO_LLM_PROVIDER`                     | ai-worker            | false  | `fixture`                | `openai-compatible`              | Model provider: google, openai-compatible, or fixture.                                                          |
| `MIRRO_LLM_MODEL`                        | ai-worker            | false  | `fixture`                | `openai/gpt-oss-120b`            | Model identifier. Production uses a model from the provider's production model list.                            |
| `MIRRO_LLM_API_KEY`                      | ai-worker            | true   | ``                       | ``                               | Model provider API key.                                                                                         |
| `MIRRO_LLM_BASE_URL`                     | ai-worker            | false  | ``                       | `https://api.groq.com/openai/v1` | OpenAI-compatible provider base URL.                                                                            |
| `MIRRO_EMBEDDING_MODEL`                  | ai-worker            | false  | `BAAI/bge-small-en-v1.5` | `BAAI/bge-small-en-v1.5`         | FastEmbed model identifier.                                                                                     |
| `MIRRO_WHISPER_MODEL`                    | ai-worker            | false  | `base.en`                | `base.en`                        | Whisper transcription model.                                                                                    |
| `MIRRO_WORKER_CONSUMER`                  | ai-worker            | false  | `worker-local`           | `worker-local`                   | Unique stream consumer name.                                                                                    |
| `MIRRO_MODEL_CACHE_DIR`                  | ai-worker            | false  | `/models`                | `/models`                        | Downloaded model cache directory.                                                                               |

## Provider validation

- `google` requires `MIRRO_LLM_MODEL` and `MIRRO_LLM_API_KEY`.
- `openai-compatible` requires `MIRRO_LLM_MODEL` and `MIRRO_LLM_BASE_URL`.
- `fixture` needs no provider credentials.
- Production selects a stable Flash model only after checking the provider model list.

## Related

- [Local development](../guides/local-development.md)
- [Deployment](../guides/deployment.md)
