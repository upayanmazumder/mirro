# Submission

This page holds the submission text and production check results.
The author controls the final visibility change and submission.
Issue #39 stays open until the remaining acceptance checks pass.

## Links

- Repository: <https://github.com/upayanmazumder/mirro>
- Live app: <https://mirro.upayan.dev>
- API base for test hooks: <https://api-mirro.upayan.dev>
- Architecture: [ARCHITECTURE.md](../../ARCHITECTURE.md)
- Documentation index: [docs/README.md](../README.md)

## Three-line description

The following description uses fewer than 600 characters:

> Mirro is a realtime collaborative whiteboard with an AI facilitator.
> It uses Yjs over a Rust sync server, a Go API, Postgres, Valkey, and a Python AI worker.
> AI jobs cluster notes, draw diagrams, summarize boards, critique designs, and turn voice into stickies as undoable CRDT changes.

## Production checks

An authorized agent ran these checks on 21 December 2026, after Mirro PR #86 merged.
Argo CD completed its PostSync seed hook at revision `9af0bc6`.
The cluster audit is [cluster PR #144](https://github.com/upayanmazumder/cluster/pull/144).

| Check                    | Observed result                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Argo CD `mirro`          | Synced, Healthy, and operation Succeeded. The seed hook reported its expected success count.                                                    |
| Workload pods            | Seven pods Ready with zero restarts. Two API and two sync replicas ran.                                                                         |
| Node memory requests     | 7,486 MiB, or 96%, below the 98% acceptance limit.                                                                                              |
| Direct API evaluator     | Passed through `https://api-mirro.upayan.dev`.                                                                                                  |
| Vercel evaluator rewrite | Passed through `https://mirro.upayan.dev/api/*`.                                                                                                |
| Demo sign-in             | Headless Chromium signed in as `owner@mirro.demo` and opened `Mirro demo`.                                                                      |
| Demo data                | Exactly one `Mirro demo` workspace existed, with the retro and URL shortener boards.                                                            |
| WebSocket                | A fresh board ticket connected to `wss://sync-mirro.upayan.dev` from the production web origin.                                                 |
| GitHub sign-in start     | HTTP 302 to `github.com/login/oauth/authorize`, with the production client ID, callback, and state.                                             |
| Concurrent canvas edits  | Six private browser contexts created six distinct stickies concurrently. The API retained all six, and another connected canvas displayed them. |

The evaluator commands were:

```sh
scripts/eval-smoke.sh https://api-mirro.upayan.dev
scripts/eval-smoke.sh https://mirro.upayan.dev
```

Both commands exited with status 0 and printed:

```text
eval smoke: 50 created, 10 patched, viewer 403, commenter 403, anonymous 401, GET 50 OK
```

The script appends `/api` to its base URL.
Do not pass a base URL that already ends in `/api`.

### AI and interface checks

The first production diagram job reached the worker, then failed with `ai_provider_unavailable`.
The provider returned HTTP 404 for the retired `gemini-2.5-flash` model.
Mirro PR #88 selects the verified stable `gemini-3.8-flash` model.
The production account listed that model, and a schema-constrained JSON probe returned HTTP 200.

The initial Objects panel check exposed a defect, which Mirro PR #87 corrected.
The repeated check used six private browser contexts with independent demo logins.
Each context created one sticky, and all six Objects panels displayed all six expected texts.
The API returned the same six objects.

The model ConfigMap updated after PR #88, but the existing worker process retained its old environment.
Mirro PR #89 adds configuration checksums so configuration-only changes trigger pod rollouts.
Its Helm checks and local Kubernetes smoke passed.
GitHub blocked the required CI aggregator because account payments failed or the spending limit needs an increase.
An authorized interim worker restart loaded `gemini-3.8-flash` from the synced ConfigMap.
The permanent rollout change still needs its required CI gate and merge.

The agent then attempted all five AI job kinds through the production API:

| Kind     | Result                                                                                                          | Undo result                                                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Cluster  | Failed with `internal_error`. Hugging Face Xet attempted to write its cache under the read-only home directory. | No successful change to undo.                                                                             |
| Diagram  | Failed with `ai_provider_unavailable`. The provider returned HTTP 400 for the structured diagram request.       | No successful change to undo.                                                                             |
| Summary  | Succeeded and created six objects.                                                                              | Reverted six objects with zero conflicts. The API returned the original six-object baseline.              |
| Critique | Succeeded and created two comment threads.                                                                      | Reverted both threads with zero conflicts. No threads remained, and the object baseline stayed unchanged. |
| Voice    | Failed with `ai_output_invalid` during Whisper model loading. The upload used generated speech in an Ogg file.  | No successful change to undo.                                                                             |

The successful undo checks used the shared API operation.
Per-job observation of AI effects and undo in a second browser remains unchecked.

### Remaining acceptance checks

- Correct the cluster cache, structured diagram request, and voice model-loading failures. Repeat those production job checks.
- Check each successful AI result and its undo in another connected browser.
- Restore GitHub Actions billing, then complete the permanent rollout change in PR #89.
- Complete the browser end-to-end suite.
- Record the 2,000-object load and pan measurements.
- Check preview sign-in and WebSocket access from an authorized Vercel session. The tested preview required Vercel authentication.

## Submission moment

The repository and all three GHCR packages remain private.
Neither the author nor the agent submitted the form.

When the author explicitly authorizes submission:

1. Complete the remaining acceptance checks above.
2. Make the repository and packages public.
3. Check that evaluators can open the repository and live app without the author.
4. Submit the repository URL, live URL, and three-line description through the contest form.
5. Keep the live service available through 31 January 2027.

## Related

- [Submission checklist](requirements.md#9-submission-and-documentation-checklist)
- [Roadmap](roadmap.md)
- [AI usage](ai-usage.md)
