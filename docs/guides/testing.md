# Testing

This guide describes the test layers and how to run them.
Contributors read it before they add or change tests.

## Targets

| Command                     | What it runs                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `make test`                 | `scripts/env-test.sh` and the test target for each area whose source exists.                                        |
| `make lint`                 | The lint target for each area whose source exists.                                                                  |
| `make web-check`            | Web and package lint, typecheck, knip, dependency-cruiser, Vitest, and a Vite build.                                |
| `make api-check`            | Go format diff, golangci-lint, `go mod tidy -diff`, deadcode, and race tests with 80% internal coverage.            |
| `make sync-check`           | `cargo fmt --check`, clippy with `-D warnings`, cargo-machete, and `cargo llvm-cov` with an 80% line gate.          |
| `make worker-check`         | uv sync, ruff check and format check, pyright strict, deptry, vulture, import-linter, and pytest with 80% coverage. |
| `make contracts-check`      | Redocly lint, buf lint and format, route consumer check, `make gen`, and a generated-file diff check.               |
| `make helm-check`           | Helm lint, kubeconform, kube-linter, and helm-unittest.                                                             |
| `make smoke BASE_URL=<url>` | The evaluator contract smoke test.                                                                                  |
| `make e2e`                  | Starts `make stack` and runs Playwright Chromium tests.                                                             |
| `make verify`               | Lint, test, contracts, Helm, and image builds.                                                                      |

Run only the target that covers your change, unless the issue asks for more.

## Web

Vitest runs in jsdom with Testing Library under `Makefile` targets.
`pnpm -r --if-present run test` runs the web app and `packages/board-model`.
Tests cover the API client and error mapping, session refresh across tabs, and forms.
They also cover the Objects panel, camera math, snapshots, undo, persistence, keyboard shortcuts, and canvas rendering helpers.
`apps/web/src/vercel.test.ts` reads `apps/web/vercel.json` and checks the security headers.
Coverage excludes generated API files and the generated route tree.

The Playwright suite lives in `apps/web/e2e`. It covers auth, boards, roles, realtime with six people, offline merge, history and restore, comments and mentions, AI jobs and undo, export, performance at 2,000 objects, and accessibility.
The CI `e2e` job builds and starts `make stack` with `MIRRO_LLM_PROVIDER=fixture`, runs the smoke test, and then runs Playwright Chromium in shards.

## API

`make test-api` and `make test-sync` run under `scripts/with-test-infra.sh`.
It starts one Postgres 18 and one Valkey 8 container, with the images pinned in `deploy/compose/compose.yaml`, and hands their URLs to every test process.
Go tests take their own Valkey database number, and tests in both languages clone a fresh Postgres database from a migrated template.
Without the script, each Go package and each Rust test starts its own containers.
`scripts/go-coverage.sh` runs `go test -race -shuffle=on -count=1` and checks that handwritten `internal/` coverage is at least 80%, excluding generated packages and database query code.

The suite covers auth sessions, refresh rotation and reuse, CSRF origin checks, and GitHub sign-in with a fake provider.
It covers workspaces, boards, members, share links, the role matrix across routes, object validation, and idempotency.
The rest covers versions, comments, notifications, AI jobs, voice upload cleanup, the evaluator session, readiness, body limits, the error catalog, and the outbox relay.

The evaluator smoke script in `scripts/eval-smoke.sh` creates a session and sends 50 concurrent object requests from two roles.
It patches 10 objects, checks 403 and 401 responses, and verifies the final list.

## Sync

Rust unit tests live beside the modules under `services/sync/src`.
Integration tests under `services/sync/tests` use the shared Postgres and Valkey, and each test gets its own database.
They cover concurrent convergence with shuffled and duplicate delivery, WebSocket persistence, and read-only drops.
They also cover fan-out between two sync instances, changeset round trips and conflict skips, and version save and restore.
`cargo llvm-cov` enforces 80% line coverage.
The fractional index port shares `testdata/fractional-index.json` with the TypeScript package.

## AI worker

Pytest runs the worker tests with asyncio.
Most tests replace the model with a pydantic-ai `FunctionModel` or fake clients.
`services/ai-worker/tests/test_diagram.py` marks the real Graphviz test with `integration` and skips it when `dot` is absent.
The suite covers configuration validation, the stream consumer, dead letters, job stages, and cancellation.
It also covers clustering, diagram layout, summary, critique, voice, prompt injection containment, and the internal API client.
Coverage is enforced at 80%.

## Contracts and chart

`make contracts-check` runs Redocly lint, buf lint and format, `scripts/check-routes.mjs`, and `make gen` followed by `git diff --exit-code`.
`scripts/check-routes.mjs` checks that every operation with consumer `web` has a generated call site in `apps/web/src`.
`scripts/env-test.sh` checks `.env` generation, secret lengths, Ed25519 key format, existing-file preservation, and symlink preservation.

`make helm-check` runs `helm lint` for local and production values and checks rendered manifests with `kubeconform` and kube-linter.
It also runs the helm-unittest suites in `deploy/helm/mirro/tests`.
The tests assert hardening, probes, resources, network policies, scaling objects, ingress hosts, and that no Secret renders.

## CI

`.github/workflows/ci.yml` uses `dorny/paths-filter` to choose jobs and skips a job when its area files are absent.
Jobs cover web, packages, api, sync, worker, contracts, helm, actions, images, k8s-e2e, e2e, and security.
The `CI` check needs every job and fails on any failure or cancellation. Skipped jobs pass.
The `security` job runs gitleaks on full history, osv-scanner on lockfiles, govulncheck on Go modules, cargo-deny on Rust, and Trivy on the file system.

`.github/workflows/pr-policy.yml` checks the pull request title with commitlint and requires `Closes #N` or `Part of #N` in the body.
Dependabot pull requests skip those checks.

## Related

- [Contributing](contributing.md)
- [Local development](local-development.md)
- [Benchmarks](../operations/benchmarks.md)
