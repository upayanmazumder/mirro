# ADR 0006: Keep the public HTTP API unversioned under `/api`

The public HTTP API lives under `/api` with no version prefix.
The evaluator routes keep the exact paths and response shapes from the brief.
Contract changes stay additive, and CI checks them against the OpenAPI source.

- Status: Accepted
- Date: 2026-12-21
- Related: [requirements section 6](../project/requirements.md#6-exact-evaluator-api-contract), [HTTP API](../reference/http-api.md)

## Context

The brief fixes four evaluator routes: `POST /api/eval/session`, `GET /api/boards/{board_id}/objects`, `POST /api/boards/{board_id}/objects`, and `PATCH /api/boards/{board_id}/objects/{id}`.
It fixes their field names and the `{"objects": [...]}` and `{"id"}` shapes.
Section 12 of the requirements says not to add a version prefix, a response envelope, or mandatory pagination to these routes.
The web app is the only other consumer of the public API, and it ships from the same repository.

## Decision

- Serve every public route under `/api`, with no `/v1` segment.
- Keep the evaluator routes exactly as the brief states.
- Other routes return flat resources. Lists use `{items, next_cursor}`.
- `api/public` (OpenAPI 3.1) is the single source of the contract. Go, TypeScript, and zod code are generated from it.
- Every operation declares `x-consumers` (`web`, `worker`, `evaluator`). A Redocly rule enforces it.
- Changes are additive. A breaking change to an `evaluator` operation is not allowed.
- The internal worker API is a separate spec under `/internal`, on its own port.
- WebSocket paths carry `/v1` because the sync protocol can change independently of HTTP.

## Consequences

- The evaluator contract and the product API share one router, one auth resolver, and one role check.
- The web app and the API deploy from one commit. Generated clients keep them in step.
- A future breaking change needs a new path or a new field, not a new version.
- External clients other than the evaluator are not supported.

## Alternatives rejected

- **`/api/v1` with aliases for the evaluator routes.** Two paths for one handler double the test surface. The brief asks for the exact routes.
- **Version through a header or media type.** The evaluator sends no such header. Every request would fall back to a default version.
- **A response envelope such as `{data: ...}`.** It breaks the fixed evaluator shapes.
