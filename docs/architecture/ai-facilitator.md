# AI facilitator

This page explains how AI jobs run and how they change a board.
Contributors read it before they change the worker, the job API, or the AI panel.

## Pipeline

The API accepts a job from an owner or editor.
It stores the job row in one transaction with a Valkey stream entry in the outbox.
A board can start 10 jobs in 10 minutes. A user can start 30 jobs in 10 minutes and have at most 10 unfinished jobs from the last 15 minutes.
The worker consumes `mirro:ai-jobs` with concurrency two and `mirro:voice-jobs` with concurrency one through consumer group `mirro-workers`.
It reads with a five-second block and claims stale entries every 30 seconds.
An entry delivered three times moves to `mirro:ai-jobs:dead` and the job fails with `ai_job_retries_exhausted`.

For each job the worker calls `POST /internal/ai-jobs/{id}/start`.
A 409 means another worker took the job, so the worker acknowledges and skips it.
The worker reports progress at 10 "Reading board", 40 "Thinking", 70 "Laying out", 90 "Applying", and 100 "Done".
Each progress response returns the job state. A `canceled` state stops the job before it applies edits.
Transport errors retry twice after one second and four seconds.
On a known failure the worker calls `/fail` with a catalog code such as `ai_provider_unavailable`, `ai_output_invalid`, or `ai_job_timeout`.
The worker acknowledges the stream entry only after `/complete` or `/fail` succeeds.

Features run through `JobRunner` in three stages: `think`, `layout`, and `apply`.
`apply` calls sync `ApplyMutations` with origin `ai:{job_id}` and actor `requested_by`.
Sync returns a changeset that contains `created`, `updated` with `before` and `after`, and `deleted` objects.
The API stores the changeset on the job when the worker calls `/complete`.

## Agents and providers

Each feature has one pydantic-ai agent with a static system prompt, a typed output model, `retries=1`, a 60-second timeout, and no tools.
The system prompt states that user content is untrusted data.
Board text and transcripts enter only the model user message.
Supported providers are in [Configuration](../reference/configuration.md):

- `google` uses `GoogleModel` and `GoogleProvider` with tool output. Gemini rejects large native schemas.
- `openai-compatible` uses `OpenAIChatModel` and `OpenAIProvider` with native structured output. It serves Groq in production and an optional local Ollama.
- `fixture` uses `FunctionModel` with deterministic responses built from the request. Local development and tests use it.

Exhausted output validation maps to `ai_output_invalid`.
Provider failures map to `ai_provider_unavailable`.

## Features

### Cluster selected notes

The worker embeds the selected sticky text with FastEmbed, normalizes the vectors, and runs agglomerative clustering with cosine distance and average linkage.
The image bundles the default embedding model, so a cluster job never downloads it. A worker that sets another `MIRRO_EMBEDDING_MODEL` downloads that model into the model cache on its first job.
For four or more notes it picks k from 2 to 8 by silhouette score. For fewer than four notes it uses one group.
The LLM gives each group a label of at most 40 characters. If the model fails, the worker uses the top three c-TF-IDF terms.
It creates one frame per theme in a row 120 px to the right of the selection.
Each frame has a 24 px grid inside.
The worker then updates `x`, `y`, and `parent` on the selected notes.
At most 40 objects are created.

### Text to diagram

The LLM returns a graph with at most 40 nodes and 80 edges.
Node kinds are `service`, `client`, `external`, `datastore`, and `queue`.
The worker converts the graph to Graphviz DOT, runs `dot -Tjson` with `create_subprocess_exec` and a 10-second timeout, and maps the layout back to objects.
Service, client, and external nodes become rects. Datastores and queues become ellipses. Groups become frames. Edges become connectors bound to their endpoints.
The layout flips the y axis and scales points by 1.33 px per point. The result sits at the requested `x, y`.

### Summary

The worker collects up to 30,000 characters of board text in reading order, either from the whole board or from the selected objects.
The LLM returns a summary of at most 120 words, at most six key points, and action items.
The worker creates a frame named `Board summary · {date}` with a text object and one sticky per action item.
The full result is stored in `ai_jobs.result`.

### Design critique

The LLM returns at most 12 findings.
The worker creates one comment thread per finding through `POST /internal/boards/{board_id}/threads`, authored by the `mirro-ai` system user.
It validates that any referenced object id exists on the board.
The API turns any mention in an AI-authored thread into plain text, so AI comments notify nobody.
When thread creation fails partway, it deletes the threads it created.
The changeset lists `comment_thread_ids`, and revert deletes those threads through `DELETE /internal/threads/{thread_id}`.
Revert leaves human-authored threads in place.

### Voice notes

The API accepts multipart audio with `kind=voice` and `audio` as WebM or Ogg.
The audio file is at most 2 MiB and the request is at most 2.5 MiB.
The worker reads the audio through `GET /internal/ai-jobs/{id}/audio` and transcribes it with faster-whisper using the configured model, `base.en` by default, on CPU with int8.
The Whisper model loads lazily and unloads after 300 seconds without a voice job.
The image bundles the default Whisper model, so a voice job never downloads it. A worker that sets another `MIRRO_WHISPER_MODEL` downloads that model into the model cache on its first job.
The LLM turns the transcript into at most 12 notes of at most 140 characters each. If the language model fails, the worker splits the transcript by sentences.
Notes become stickies in a grid at the requested `x, y`.
The API deletes the audio blob when the job succeeds, fails, or is canceled.

## Cancellation and undo

Cancel stops a queued job or asks a running worker to stop before it applies edits.
Undo for everyone reverts the stored changeset.
Revert restores a field only when its current value still equals the AI `after` value. It skips fields that another user changed and reports them in `skipped_conflicts`.
The web undo stack records a successful AI job as an AI entry for the requester and calls revert when the user undoes it.
The revert behavior is also documented in [Realtime sync](realtime-sync.md#mutations-and-changesets).

## Limits

- 10 AI jobs per board per 10 minutes.
- At most 40 created objects per job.
- Updates only to selected object ids.
- At most 12 comments in a critique.
- 30,000 characters of board text per summary or critique.
- 2 MiB audio blob and 2.5 MiB multipart request.

These limits and the no-tools rule contain prompt injection.
See the [threat model](../security/threat-model.md) for the full control list.

## Related

- [Threat model](../security/threat-model.md)
- [Events](../reference/events.md)
- [Configuration](../reference/configuration.md)
- [ADR 0005](../adr/0005-ai-edits-as-crdt-transactions.md)
