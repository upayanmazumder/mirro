# Mirro agent context

Build Mirro, a realtime collaborative whiteboard with an AI facilitator.
Read [requirements](docs/project/requirements.md), especially sections 5, 6, and 8.
The approved scope includes M1–M6, G1–G2, and B1–B3.

## Repository map

Directories below describe the target layout. Some arrive in later issues.

- `.agents/`: canonical skills and their license notices.
- `.claude/`: Claude Code skill link to `.agents/skills`.
- `.github/`: workflows, issue forms, PR template, and ownership.
- `api/`: split public and internal OpenAPI contracts.
- `proto/`: internal BoardSync gRPC contract.
- `apps/`: React web app in `apps/web`.
- `packages/`: shared board model and geometry.
- `services/`: Go API, Rust sync service, and Python AI worker.
- `catalog/`: shared errors, capabilities, configuration, and templates.
- `tools/`: contract generators and load generator.
- `testdata/`: cross-language fixtures.
- `deploy/`: Compose files and the shared Helm chart.
- `docs/`: project, architecture, guides, reference, and operations.
- `scripts/`: environment setup and evaluator smoke checks.

## Commands

Tooling arrives with the scaffold. Use `make help` to inspect available targets.

- Setup: `make setup`, `make env`, `make gen`.
- Development: `make dev`, `make stack`, `make logs`, `make down`.
- Data: `make migrate`, `make seed`, `make reset` (deletes local data after confirmation).
- Area checks: `make web-check`, `make api-check`, `make sync-check`, `make worker-check`.
- Contract and deployment checks: `make contracts-check`, `make helm-check`.
- Wider checks: `make lint`, `make test`, `make e2e`, `make smoke BASE_URL=<url>`.
- Packaging: `make images`, `make k8s-local`, `make k8s-local-down`, `make load`, `make verify`.

## Rules

- Use one issue and one PR. Never push directly to `main` or force-push.
- Follow [contributing](docs/guides/contributing.md) and [delivery](.agents/skills/mirro-delivery/SKILL.md).
- Apply only a `type:*` label. Use fields in Project **Mirro** for Area, Requirement, and Priority.
- The repository and GHCR packages are public. Do not change their visibility.
- Do not commit secrets, even encrypted secrets. Production secrets belong in the cluster repository.
- Explain non-obvious reasons in comments. Do not restate code or commit dead code and TODOs.
- Use short sentences, active voice, and no semicolons in documentation and UI text.
- Preserve evaluator routes and response shapes. Generate shared contracts rather than copying them.
- Keep feature ownership clear. Review functions above 50 lines and handwritten files above 300 lines.
- Use barrels only at package entry points. Follow formatter defaults.
- Use TanStack Router on the web. Do not use or vendor the React Native `react-navigation` skill.
- Project rules override generic skill examples. Never copy prohibited tools or example credentials.
- Run only relevant checks. Report the commands and results you actually observed.

## Skills

Read the [skills index](.agents/skills/README.md), then load the matching `SKILL.md` files.
`.agents/skills` serves omp and Codex. `.claude/skills` links to the same copy.
Use the five `mirro-*` skills for repository-specific procedures.
