# Submission

This page contains the links, demo access, and text for the submission form.
The production checks below use the public deployment.
No contest submission was sent.

## Links

- Live app: <https://mirro.upayan.dev>
- Public repository: <https://github.com/upayanmazumder/mirro>
- API base: <https://api-mirro.upayan.dev>
- [Architecture](../../ARCHITECTURE.md)
- [AI usage](ai-usage.md)

## Three-line description

```text
Mirro is a realtime collaborative whiteboard with sticky notes, shapes, connectors, comments, and version history.
Its AI facilitator clusters notes, draws diagrams, summarizes boards, critiques designs, and converts voice into notes. Everyone sees the edits and can undo AI changes.
React, Go, Rust, and Python use Yjs, Postgres, and Valkey. The app runs on Vercel and Kubernetes with GitOps delivery.
```

## Demo access

Open the live app in an incognito window. Sign in with one of these accounts.
All four accounts use the public demo password `mirro-demo-2026`.

| Role      | Email                  | Access                                   |
| --------- | ---------------------- | ---------------------------------------- |
| Owner     | `owner@mirro.demo`     | Edit, comment, run AI, and manage access |
| Editor    | `editor@mirro.demo`    | Edit, comment, and run AI                |
| Commenter | `commenter@mirro.demo` | Read and comment                         |
| Viewer    | `viewer@mirro.demo`    | Read only                                |

Choose the **Mirro demo** workspace. Open **Sprint 42 retro** or **URL shortener design**.
Use separate incognito contexts to test different accounts.

## Evaluator test hooks

Production enables `MIRRO_EVAL_HOOKS_ENABLED=true`.
The live app forwards `/api/*` requests to the API.
The direct API base above serves the same routes.

Create an isolated evaluator board:

```sh
BASE_URL=https://mirro.upayan.dev
SESSION=$(curl --fail-with-body --silent --show-error \
  -X POST "$BASE_URL/api/eval/session")
BOARD_ID=$(printf '%s' "$SESSION" | jq -r .board_id)
OWNER_TOKEN=$(printf '%s' "$SESSION" | jq -r .owner_token)
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  "$BASE_URL/api/boards/$BOARD_ID/objects"
```

The session response contains `board_id`, `owner_token`, `editor_token`, `commenter_token`, and `viewer_token`.
Send the appropriate bearer token with object requests.
Use `GET` or `POST /api/boards/{board_id}/objects` to read or create objects.
Use `PATCH /api/boards/{board_id}/objects/{id}` to update an object.
See the [exact evaluator contract](requirements.md#6-exact-evaluator-api-contract) for request shapes.

From a clone, run the full evaluator smoke check:

```sh
scripts/eval-smoke.sh https://mirro.upayan.dev
```

## Production verification

### 26 December 2026

The repository and the three GHCR images are public.

- `scripts/eval-smoke.sh` passed against `https://mirro.upayan.dev` and `https://api-mirro.upayan.dev`.
- The session response had exactly the five contract fields. Each token started with `mro_`.
- An editor created one object of each type: `sticky`, `rect`, `ellipse`, `text`, `connector`, and `frame`. Each POST returned 201 with `{"id"}` and a `Location` header.
- GET returned every object with `id`, `type`, `x`, `y`, `w`, `h`, and `text`. PATCH returned 200 with the updated object.
- A commenter POST and a viewer PATCH returned 403. Viewer and commenter GET returned 200. An owner token from another session got 404.
- A POST without `text` or with an unknown `type` returned 422 `validation_error`. A POST without `Content-Type: application/json` also returned 422.
- An owner thread that mentioned the editor gave the editor one unread `mention` notification.
- A new browser profile signed in as `owner@mirro.demo` and opened **Sprint 42 retro**.
- PNG and SVG exports of **Sprint 42 retro** were correct. The PDF export was a blank page.
- After [PR #316](https://github.com/upayanmazumder/mirro/pull/316) deployed, the live PDF export was 14,825 bytes. `pdftotext` read the frame titles and notes.
- Anonymous GHCR tokens pulled the manifest of each production digest with HTTP 200.
- `trivy image --scanners secret --image-config-scanners secret` found zero secrets in each production digest.

| Image             | Production digest                                                         | Secrets |
| ----------------- | ------------------------------------------------------------------------- | ------: |
| `mirro/api`       | `sha256:7bacd324d32e527e9d175aed863eb059a1cef6f85139c96e48d1e514f4f45ce8` |       0 |
| `mirro/sync`      | `sha256:be81263ffd82e1c4258ae3f9d2a9f27fb2b03d2fbc2994f9e84207c0a3331767` |       0 |
| `mirro/ai-worker` | `sha256:193063c4846d6cf6a9932518c79c1e8a4b78ecba3baa385c409379b5faf354bb` |       0 |

### 22 December 2026

Checks completed on 22 December 2026, IST, after [PR #90](https://github.com/upayanmazumder/mirro/pull/90).

- [Images run](https://github.com/upayanmazumder/mirro/actions/runs/50890124016) published and signed the worker image.
- Image Updater [wrote the worker digest](https://github.com/upayanmazumder/mirro/commit/fa4aea73cc27dd349ebdab17b86a64cca641b628).
- Argo CD reported `mirro` Synced and Healthy. All seven pods were Ready with zero restarts.
- The new worker used digest `sha256:46916c142c49f2f5e47b1c1218c3fdf039a3db38fb5333dba65b2aaf1537af3a`.
- Node memory requests were 96%. No Mirro pod was Pending.
- The evaluator smoke passed once: 50 objects created, 10 patched, viewer 403, commenter 403, anonymous 401, and GET 50.
- An earlier [production check](https://github.com/upayanmazumder/mirro/pull/75) used six fresh browser contexts with independent demo logins. Each created a sticky note, and all canvases and Objects panels converged.
- The demo owner ran every AI kind through the production UI. A second browser checked the shared changes.
- Voice used generated speech through Chromium's file-backed microphone and the app's MediaRecorder controls.
- Each **Undo for everyone** restored the six original objects and left zero comment threads. Every undo reported zero conflicts.

| AI kind  | Job ID                                 | Applied result                      | Undo result          |
| -------- | -------------------------------------- | ----------------------------------- | -------------------- |
| Cluster  | `392182ab-c45d-4195-8540-27283e14ddb9` | Two frames and six rearranged notes | 20 changes reverted  |
| Diagram  | `cb9ab58f-4462-421a-b6e1-de1eaf484d45` | Ten objects                         | Ten changes reverted |
| Summary  | `356dd884-a58d-4043-b435-3ece0c2d4c8b` | Six objects                         | Six changes reverted |
| Critique | `2c98b8e8-059c-46e1-a2d9-870bf6f96ee6` | Four comment threads                | Four threads removed |
| Voice    | `7d4268a9-1ce3-434d-9d63-a69b827f52dc` | Two sticky notes                    | Two objects removed  |

All five jobs reached `succeeded` before undo and `reverted` after undo.
The object comparison excluded only `updatedAt`, which changes during undo.

## Related

- [Submission checklist](requirements.md#9-submission-and-documentation-checklist)
- [Roadmap](roadmap.md)
