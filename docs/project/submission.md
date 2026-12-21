# Submission

This page holds the material for the contest submission.
The author uses it to fill in the submission form before the deadline.
Issue #39 (I38) records the final smoke test result and closes the submission step.

## Links

- Repository: <https://github.com/upayanmazumder/mirro>
- Live app: <https://mirro.upayan.dev>
- API base for test hooks: <https://api-mirro.upayan.dev>
- Architecture: [ARCHITECTURE.md](../../ARCHITECTURE.md)
- Documentation index: [docs/README.md](../README.md)

## Three-line description

Draft, at most 600 characters:

> Mirro is a realtime collaborative whiteboard with an AI facilitator.
> It uses Yjs over a Rust sync server, a Go API, Postgres, Valkey, and a Python AI worker.
> AI jobs cluster notes, draw diagrams, summarize boards, critique designs, and turn voice into stickies as undoable CRDT changes.

## Production smoke test

The production smoke test result is recorded here by issue #39.
Use `make smoke BASE_URL=https://mirro.upayan.dev` after the launch steps complete.
The expected output is:

```text
eval smoke: 50 created, 10 patched, viewer 403, commenter 403, anonymous 401, GET 50 OK
```

Until issue #39 records the run, this page makes no claim that production smoke passed.

## Related

- [Submission checklist](requirements.md#9-submission-and-documentation-checklist)
- [Roadmap](roadmap.md)
- [AI usage](ai-usage.md)
