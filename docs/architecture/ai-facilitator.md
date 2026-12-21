# AI facilitator

This page explains how AI jobs run and how they change a board.
Contributors read it before they change the worker or the AI panel.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- The job path from the API through a Valkey stream to the worker.
- Clustering, text-to-diagram, summary, critique, and voice notes.
- Changesets and undo for everyone.
- The limits that contain prompt injection.

## Shared jobs

Owners and editors can run AI jobs. Each board can start 10 jobs in 10 minutes.
The API stores the job and queue entry in one transaction.
Board events update progress for all collaborators.

Cancel stops a queued job or asks a running worker to stop before it applies edits.
Undo for everyone reverts the stored changeset.
It preserves fields that another user changed after the AI edit.

## Critique and voice

Critique adds up to 12 comment threads from Mirro AI.
Undo removes those threads. It does not remove human-authored threads.

Voice accepts WebM or Ogg audio files up to 2 MiB.
The full multipart request must not exceed 2.5 MiB.
The worker loads the configured Whisper model only when a voice job needs it.
It releases the model after five idle minutes.
The worker turns the transcript into up to 12 editable sticky notes.
Each note has at most 140 characters.
If the language model fails, the worker splits the transcript into sentences.
The API deletes the audio when the job succeeds, fails, or is canceled.

Board text and transcripts enter only the model's user message.
The model has no tools. Typed output schemas limit its effects.

## Related

- [Threat model](../security/threat-model.md)
- [Events](../reference/events.md)
