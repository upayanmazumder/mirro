---
name: mirro-contracts
description: "Change Mirro HTTP, evaluator, catalog, or BoardSync contracts and regenerate all consumers with Redocly, buf, and make gen."
---

# Mirro contracts

Read `docs/project/requirements.md` sections 5, 6, and 8.
Read `docs/reference/http-api.md` and `docs/reference/realtime-protocol.md`.

## HTTP source layout

1. Edit OpenAPI 3.1 under `api/public` or `api/internal`.
2. Keep root specs limited to metadata, servers, tags, security, and path references.
3. Put each path item in `paths/*.yaml` with Redocly split naming.
4. Put reusable schemas, responses, parameters, and security schemes in `components`.
5. Use lowercase static path segments. Use underscores only inside parameter names.
6. Give each operation one tag and a camelCase verb-first `operationId`.
7. Declare `x-consumers` from `web`, `worker`, `evaluator`, and `browser` (navigation-only routes with no SDK call).
8. Add `x-idempotent: true` and the shared header for non-idempotent web POSTs.
9. Keep typed list filters, sort enums, cursor, and limit parameters in the contract.

`api/redocly.yaml` extends `recommended`.
Require operation ids, a 4xx response, used components, valid paths, and consumer declarations.
Disable alphabetical tag ordering.
Define realtime event payloads once as `RealtimeEvent` with a `type` discriminator.
Reference that schema through `GET /api/config` under `x-realtime-events`.

## Evaluator invariants

- Do not add a version prefix or a response envelope.
- Keep `POST /api/eval/session` behind `MIRRO_EVAL_HOOKS_ENABLED`.
- Return exactly `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`.
- Keep `GET|POST /api/boards/{board_id}/objects`.
- Keep `PATCH /api/boards/{board_id}/objects/{id}`.
- GET returns `{"objects":[...]}`. POST returns an object containing `id`.
- Keep object fields `id`, `type`, `x`, `y`, `w`, `h`, and `text`.
- Keep types `sticky`, `rect`, `ellipse`, `text`, `connector`, and `frame`.
- Preserve bearer authentication and server-side authorization.
- Route object changes through the same CRDT that browsers use.

## Generation and RPC

1. Update catalogs when errors, capabilities, configuration, or templates change.
2. Edit BoardSync in `proto/mirro/sync/v1/sync.proto` when RPC behavior changes.
3. Keep buf v2 lint `STANDARD` and breaking policy `FILE`.
4. Run `make gen`. Catalog generation runs before spec bundling.
5. Commit generated Go, TS, Python, and catalog outputs with their sources.
6. Run `make contracts-check` for Redocly, buf, and generation drift checks.
7. Run the checks for affected consumers.

`buf generate` owns Go connect and Python bindings.
Rust uses tonic 0.14 with `tonic-prost-build`, not `tonic-build` or `y-sync`.
Keep errors in `catalog/errors.yaml` and authorization capabilities in `catalog/capabilities.yaml`.
Do not add handwritten copies of generated types, query keys, or role matrices.
