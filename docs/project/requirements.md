# Mirro: requirements and guidance map

This page maps the organizer requirements for Mirro to observable checks.
Evaluators and contributors read it to know what the build must deliver.
Section 12 records the user's priorities and the fixed build decisions.

## 1. Purpose and status

Mirro is a realtime collaborative whiteboard with an AI facilitator.
Teams use it for retrospectives, brainstorming, and system design sessions.

This document maps the published brief, submission guidance, FAQs, and rules.
It does not claim that any feature exists.
Acceptance checks below translate source requirements into observable outcomes. They are not an additional official test specification.

User priorities and build decisions appear in section 12.
The [roadmap](roadmap.md) maps each build step to a GitHub issue.
The organizer conflicts in section 11 stay open until the organizer answers them.

## 2. Sources and precedence

| ID  | Source                                                                          | Coverage                                                                                                                 |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| S1  | [Authenticated participant dashboard](https://indiaaiopen.acciojob.com/aiopen/) | Full Stack Developer · Scale brief, architecture, test hooks, scoring, submission form, checklist, all ten expanded FAQs |
| S2  | [Official rules](https://acciojob.com/aiopen/rules)                             | Dates, fair play, submission, walkthrough, scoring guidance, support email                                               |
| S3  | [Public event page](https://acciojob.com/aiopen)                                | General schedule, Scale guidance, public FAQs                                                                            |

Capture date: 21 December 2026.
S1 was read through OMP Browser Relay in the existing signed-in tab.
S2 and S3 were read from their public pages.
No submission, chat message, or account change was made.

Use S1 for the assigned Mirro brief, rather than the sample challenges on S3.
Conflicting sources remain unresolved unless the organizer confirms the correct rule.
The January dates below use 2027 as the calendar interpretation following December 2026.

## 3. Contest and delivery constraints

| Item                | Published requirement or guidance                                                                            | Source |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | ------ |
| Track and level     | Full Stack Developer · Scale                                                                                 | S1     |
| Work model          | Solo. No teams.                                                                                              | S1, S2 |
| Tools               | Any stack and any AI tools. Understand every line shipped.                                                   | S1     |
| Ownership           | Build the work yourself during the contest window. Explain where and why AI helped.                          | S1, S2 |
| Repository          | Fresh public GitHub repository, created after the brief unlocks on 21 December at 12 AM                      | S1, S2 |
| Commit history      | Spread commits across the build window. Sources call this “5 days.” Organizers read the history.             | S1, S2 |
| Dashboard window    | 21 December, 12 AM through 27 December, 11:59 PM IST                                                         | S1     |
| Submission deadline | Dashboard: 27 December, 11:59 PM IST. Rules: 26 December, 11:59 PM IST. See section 11.                      | S1, S2 |
| Late submissions    | Not accepted or scored                                                                                       | S1, S2 |
| Live service        | Work without the author. Keep the live link available until 31 January.                                      | S1, S2 |
| Walkthrough         | After submission. Dashboard says 20 minutes. Rules say 15–20 minutes, one attempt, camera and microphone on. | S1, S2 |
| Ranking             | Ranked within the participant's level                                                                        | S1, S2 |
| Final results       | 11 January. Company interviews start from 12 January.                                                        | S1, S2 |

Scale guidance emphasizes load, evaluation, and failure handling. [S3](https://acciojob.com/aiopen)
This guidance does not add the public clinic sample's requirements to Mirro.

## 4. Required architecture

The brief expects multiple services. It names these components. [S1](https://indiaaiopen.acciojob.com/aiopen/)

| Component            | Required responsibility                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Web client           | Interactive collaborative canvas                                                                    |
| Realtime sync server | Synchronize a conflict-free replicated data type (CRDT). Yjs and Automerge are acceptable examples. |
| Persistence          | Store snapshots and incremental updates                                                             |
| API                  | Authentication, workspaces, and permissions                                                         |
| Async AI worker      | Run facilitator tasks asynchronously                                                                |

Required integration invariants:

- Canvas edits and evaluator object mutations use the same CRDT.
- Browser clients receive evaluator mutations live.
- Offline edits merge after reconnection.
- AI results become normal CRDT edits, synchronize to participants, and remain undoable.
- The server enforces roles. Client controls alone do not satisfy M1.

The brief does not select a database, hosting provider, framework, AI model, or CRDT library.

## 5. Mandatory feature map

All requirements in this section come from S1.
The checks describe intended proof, not completed verification.

| ID  | Required behavior                                                                                                        | Acceptance check                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| M1  | Authentication, workspaces, boards, share links, and owner/editor/commenter/viewer roles                                 | Exercise each role through server requests and the UI. Confirm permitted actions work and forbidden actions fail. |
| M2  | Infinite pan and zoom. Shapes, sticky notes, text, connectors, and frames. Select, move, resize, and per-user undo/redo. | Create each object type. Manipulate objects. Check pan/zoom and undo/redo with multiple users.                    |
| M3  | CRDT sync, live cursors and names, 10+ concurrent editors, reconnect, and offline merge                                  | Edit concurrently without lost edits. Disconnect clients, make edits, reconnect, and check convergence.           |
| M4  | Snapshot compaction, version history, restore, and loading 2,000 objects in under two seconds                            | Save incremental edits, compact snapshots, reload, and restore a version. Measure loading a 2,000-object board.   |
| M5  | Object comments, mentions, and notifications                                                                             | Create comment threads on objects. Mention another user and check delivery of the notification.                   |
| M6a | Cluster selected sticky notes into labelled themes on the canvas                                                         | Select notes, request clustering, and inspect labelled themes. Check shared async behavior below.                 |
| M6b | Convert text into editable diagrams with shapes and connectors                                                           | Request a diagram, then edit its shapes and connectors. Check shared async behavior below.                        |
| M6c | Summarize the board with action items                                                                                    | Request a summary and inspect its action items. Check shared async behavior below.                                |

### M6: shared AI requirements

All three facilitator features must:

1. Run asynchronously.
2. Show progress.
3. Apply results as normal CRDT edits.
4. Synchronize results to everyone.
5. Support undo.

The brief's diagram example is “draw the architecture of a URL shortener.”
The walkthrough explicitly asks how an AI edit stays “undoable for everyone.”
The exact relationship between that phrase and per-user undo needs clarification.

### Concurrent editing targets

- Product requirement: at least 10 concurrent editors without conflicts.
- Published evaluation scenario: six browsers edit simultaneously with no lost edits.
- API scenario: many users issue evaluator requests concurrently before tests open the board in several browsers.

The six-browser evaluation example does not reduce the 10+ editor requirement.

## 6. Exact evaluator API contract

Source: S1. Keep these routes and field names unchanged.
Enable the test hooks through an environment flag on the deployed service.
The brief does not name the flag.

### Create an evaluator session

`POST /api/eval/session`

Creates a board with four users.
Returns these fields:

```json
{
  "board_id": "<board-id>",
  "owner_token": "<owner-token>",
  "editor_token": "<editor-token>",
  "commenter_token": "<commenter-token>",
  "viewer_token": "<viewer-token>"
}
```

The brief does not specify a request body or authentication for this session endpoint.

### Read board objects

`GET /api/boards/{board_id}/objects`

Send `Authorization: Bearer <token>`.
Return an `objects` array whose objects include these fields:

```json
{
  "objects": [
    {
      "id": "<object-id>",
      "type": "sticky",
      "x": 0,
      "y": 0,
      "w": 200,
      "h": 120,
      "text": "Example note"
    }
  ]
}
```

The numeric values above are examples, not prescribed defaults.
The source allows additional object fields.

### Create a board object

`POST /api/boards/{board_id}/objects`

Send `Authorization: Bearer <token>`.
The body contains `type`, `x`, `y`, `w`, `h`, and `text`.
Supported `type` values are exactly:

- `sticky`
- `rect`
- `ellipse`
- `text`
- `connector`
- `frame`

Return an object containing `id`:

```json
{
  "id": "<object-id>"
}
```

### Update a board object

`PATCH /api/boards/{board_id}/objects/{id}`

Send `Authorization: Bearer <token>`.
Update the supplied fields.
The brief does not define the PATCH response body or its complete field schema.

### Evaluator integration checks

- Enforce board access and role permissions on evaluator routes.
- Apply mutations through the same CRDT used by the canvas.
- Check concurrent requests from multiple users.
- Check that already connected browsers receive mutations live.
- Check that subsequently opened browsers load the converged board state.

These checks derive from the API contract and M1/M3.
The brief does not specify status codes, token lifetimes, connector endpoints, or frame membership fields.

## 7. Optional features and bonus

Source: S1.

| ID  | Classification | Behavior                                                               |
| --- | -------------- | ---------------------------------------------------------------------- |
| G1  | Good to have   | Export PNG, SVG, and PDF. Provide retro and user journey templates.    |
| G2  | Good to have   | Smooth panning with 2,000 objects                                      |
| B1  | Bonus          | Voice to sticky notes                                                  |
| B2  | Bonus          | AI system-design critique that leaves comments                         |
| B3  | Bonus          | Realtime collaboration across two server instances using Redis pub/sub |

B1–B3 are local tracking labels, not organizer IDs.
Smoothness also appears in the scored performance category.
The sources do not assign separate point values to individual optional or bonus features.

## 8. Evaluation and walkthrough

### Project rubric

Source: S1.

| Area                           | Published evidence                                 |   Points |
| ------------------------------ | -------------------------------------------------- | -------: |
| Authentication and permissions | Server-enforced roles                              |       10 |
| Canvas                         | Complete and reliable features                     |       15 |
| Realtime sync and presence     | Six browsers editing simultaneously, no lost edits |       20 |
| Offline, reconnect, history    | Offline merge and working restore                  |       12 |
| Performance                    | Load time and smoothness with 2,000 objects        |        8 |
| Comments                       | Threads, mentions, notifications                   |        5 |
| AI facilitator                 | All three features, synchronized and undoable      |       20 |
| Engineering                    | Tests, deployment, documentation                   |       10 |
| Core total                     | Sum of core categories                             |      100 |
| Bonus                          | Working bonus features on the live service         | Up to 30 |

Dashboard FAQ: core points plus bonus are capped at 100.
Final score: 50% project and 50% AI walkthrough.
Every requirement scores independently.
Mandatory requirements count only when they work on the live service.
Partial completion can earn points. It does not make an incomplete feature complete.

### Walkthrough preparation

Prepare to explain:

- How the CRDT resolves conflicts.
- How snapshots and incremental updates are stored.
- How AI edits stay undoable for everyone.
- Code structure and design choices.
- What failed and how it was fixed.
- Where AI helped and why.
- How AI output was checked, and where AI was not used.

The first three topics come directly from the Mirro brief.
The remaining topics come from the rules' walkthrough and scoring sections.
The three-line submission description starts the AI interview. [S1](https://indiaaiopen.acciojob.com/aiopen/)

## 9. Submission and documentation checklist

Source: S1 unless noted.
These boxes track delivery obligations, not current implementation status.

- [ ] Create a fresh public GitHub repository after the brief unlock.
- [ ] Maintain genuine commits across the build window.
- [ ] Keep secrets out of the repository and its history.
- [ ] Supply the public GitHub repository URL.
- [ ] Supply a live URL that works in an incognito window without the author.
- [ ] Keep the live service available until 31 January.
- [ ] Enable the exact evaluator hooks through the deployment environment flag.
- [ ] Preserve required endpoint names.
- [ ] Provide `README.md`.
- [ ] Document setup in `README.md`.
- [ ] Include `.env.example` without secret values.
- [ ] Include test logins in the README guidance.
- [ ] Record feature status in `README.md`.
- [ ] Record AI usage in `README.md`.
- [ ] Provide `ARCHITECTURE.md` with a diagram, data model, and trade-offs.
- [ ] Describe the build in three lines within the form's 600-character limit.
- [ ] Confirm the form's declaration about public access, required documents, authorship, and code understanding.
- [ ] Check both submitted URLs before submission.
- [ ] Complete the AI walkthrough after submission.

Links lock after submission.
If organizers cannot open the repository or live URL, the FAQ allows one chance to fix and resubmit.
This exception does not imply unrestricted edits after submission.

The checklist also says “required endpoints and tool names kept exactly.”
The Mirro brief names evaluator endpoints but does not define named AI tools.
Do not invent a tool-name contract.

## 10. Fair play, privacy, and support

- AI tools are allowed. Team submissions are not allowed. [S1](https://indiaaiopen.acciojob.com/aiopen/)
- Copied or shared code causes disqualification. [S2](https://acciojob.com/aiopen/rules)
- Impersonation during the test or walkthrough causes disqualification. [S2](https://acciojob.com/aiopen/rules)
- One account per person. Duplicate accounts are removed. [S2](https://acciojob.com/aiopen/rules)
- The organizer checks experience and may change the level or remove a participant from ranking. [S2](https://acciojob.com/aiopen/rules)
- Score decisions are final. Participants can request a re-check within 48 hours of results. [S2](https://acciojob.com/aiopen/rules)
- Participation stays confidential from the participant's employer. [S1](https://indiaaiopen.acciojob.com/aiopen/)
- Companies receive the report only when the participant applies to them. [S2](https://acciojob.com/aiopen/rules)
- Dashboard support uses the chat button, with stated availability from 9 AM to 10 PM. No timezone accompanies those hours. [S1](https://indiaaiopen.acciojob.com/aiopen/)
- Public support email: [contactus@acciojob.com](mailto:contactus@acciojob.com). The rules say replies arrive within a day. [S2](https://acciojob.com/aiopen/rules)

A public GitHub repository is publicly accessible despite the participation and report confidentiality statements.
Do not place private data or credentials in it.

## 11. Conflicts and missing specifications

| Topic               | What the sources say                                                                                                           | Treatment until clarified                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Submission deadline | S1 repeatedly says 27 December, 11:59 PM IST. S3 also says 27 December. S2 says 26 December, 11:59 PM IST.                     | Unresolved. Use 26 December as a conservative readiness target, not a confirmed official deadline. Ask organizer support. |
| Build duration      | S1 says “5 days” but gives 21–27 December. S3 separately says “six days.”                                                      | Preserve the explicit dates and genuine commit history. Do not infer an earlier start.                                    |
| Older code          | S1's FAQ answers with a fresh repository requirement. S2 requires original work built during the window.                       | Prior-code reuse is not expressly approved. Clarify before importing earlier implementation.                              |
| Free hosting        | S1 says to use any free tier listed in the brief. The visible Mirro brief contains no provider list.                           | No published provider constraint was found in the inspected brief. Hosting choice remains open.                           |
| AI undo ownership   | M2 requires per-user undo/redo. M6 requires undoable AI edits. The walkthrough says “undoable for everyone.”                   | Clarify which users can undo an AI operation and how that interacts with local undo history.                              |
| Role capabilities   | Four roles and server enforcement are mandatory. No complete permission matrix appears.                                        | Define owner, editor, commenter, viewer, and share-link capabilities before implementation.                               |
| Restore behavior    | Version history and restore are required. Collaborative restore semantics are absent.                                          | Decide authorization, presence behavior, and treatment of edits made during restore.                                      |
| Performance method  | Under two seconds for 2,000 objects. No device, network, cache, or timing boundaries are given.                                | Document the benchmark conditions and timing boundaries. Do not add the clinic sample's 3G requirement.                   |
| Async AI behavior   | Progress and CRDT results are mandatory. Failure, cancellation, retry, and summary presentation are unspecified.               | Clarify product behavior and define observable states.                                                                    |
| Object model        | Basic object fields and six types are named. Connector attachments, frame membership, styling, and comment schemas are absent. | Define these without changing required routes or fields.                                                                  |
| Notifications       | Object mentions and notifications are required. Delivery channel and read state are unspecified.                               | Clarify the intended notification experience.                                                                             |
| Evaluator details   | Environment flag name, session authentication, full schemas, status codes, and token lifetimes are absent.                     | Choose and document these details without changing the required contract.                                                 |
| Named tools         | Generic checklist mentions tool names. The assigned brief gives none.                                                          | No additional tool names are confirmed requirements.                                                                      |

The conservative deadline target is planning guidance, not an organizer ruling or a user-approved schedule.

## 12. Confirmed user priorities

These requirements come from the user, not the contest organizers.
Rows U1–U7 are the initial priorities.
Rows U8–U20 are the fixed build decisions from the build plan that the user approved on 21 December 2026.

| ID  | User requirement                                                                            | Implication or unresolved detail                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U1  | Extremely scalable system                                                                   | Define concurrent editors per board, concurrent boards, object counts, update rates, and latency targets before claiming scale.                                                                                                                                                                           |
| U2  | High engineering quality                                                                    | Quality must guide design and implementation. Agree on measurable acceptance criteria during discovery.                                                                                                                                                                                                   |
| U3  | Demonstrate technical competence to hiring teams                                            | Produce evidence the user can explain, including design trade-offs and observed behavior.                                                                                                                                                                                                                 |
| U4  | No artificial time limit on the desired quality                                             | Do not reduce the requested quality to meet an assumed development deadline. Published contest deadlines still exist.                                                                                                                                                                                     |
| U5  | Frontend choice is open                                                                     | React, Vue, and Astro are examples, not selected dependencies. Choose for the whiteboard's requirements.                                                                                                                                                                                                  |
| U6  | Backend preference includes Go, Rust, and Python                                            | A language mix is acceptable, not mandatory. No service language or framework is selected.                                                                                                                                                                                                                |
| U7  | Apply the requested design skills                                                           | Use API design, backend patterns, frontend design, frontend accessibility, and frontend patterns as relevant.                                                                                                                                                                                             |
| U8  | Ship M1–M6, G1–G2, and bonuses B1, B2, and B3                                               | B1 is voice to sticky notes. B2 is AI critique. B3 is fan-out across two or more sync instances through Valkey pub/sub. All of this work stays in scope.                                                                                                                                                  |
| U9  | Be ready to submit by 26 December 2026, 23:59 IST                                           | This is the conservative date from section 11. Milestones D1–D6 run from 21 to 26 December. The repository stays private until 25 December. It then becomes public, and so do its GHCR packages.                                                                                                          |
| U10 | Prefer current, non-deprecated open-source tools                                            | Vercel and Groq are the user's non-OSS choices. Mirro needs no object storage. If it ever does, use SeaweedFS, not MinIO. Do not use Bitnami images or charts, `tj-actions/*`, y-websocket, cargo-watch, the `y-sync` crate, `tonic-build`, go-redis, redis-py, or husky.                                 |
| U11 | Web: a React 19.3 single-page app with TypeScript strict, Vite 8, and pnpm 11               | It uses TanStack Router and Query, Zustand for canvas UI state, React Aria Components, Tailwind CSS v4, and Yjs 13.6. A custom Canvas 2D renderer draws the board. Mirro does not use tldraw because of its production license. The app renders only on the client.                                       |
| U12 | API: Go 1.27 with `net/http` and the oapi-codegen strict server                             | It uses pgx, sqlc, goose, valkey-go, slog, and OpenTelemetry. golangci-lint v2 lints it. Tests use testcontainers-go.                                                                                                                                                                                     |
| U13 | Sync: Rust 1.97.1 with tokio, axum 0.8, and yrs 0.28                                        | `yrs::sync` handles the y-protocols messages. tonic 0.14 serves the BoardSync gRPC service. sqlx stores Yjs updates and snapshots in Postgres.                                                                                                                                                            |
| U14 | AI worker: Python 3.14 with uv and pydantic-ai 2                                            | Production runs Groq `openai/gpt-oss-120b` through the `openai-compatible` provider. The `google` provider stays available. The `openai-compatible` provider also serves an optional local Ollama. The `fixture` provider serves local development and e2e tests. faster-whisper transcribes voice notes. |
| U15 | Data and contracts: Postgres 18, Valkey 8, OpenAPI 3.1, and protobuf                        | Each app has its own Postgres. Valkey holds only caches, rate limits, pub/sub, and streams. Redocly CLI 2 bundles and lints the split OpenAPI specs. buf v2 lints the BoardSync protobuf. The repository commits the generated code.                                                                      |
| U16 | Local development and packaging: make, Docker Compose Watch, k3d, and one Helm chart        | mise pins every CLI. lefthook runs the git hooks. The chart `deploy/helm/mirro` serves k3d and production with separate values files.                                                                                                                                                                     |
| U17 | Layer configuration values per environment                                                  | Compose reads `.env` from `make env`. k3d reads `values-local.yaml` and a Secret made from `.env`. Production reads `values-prod.yaml`, `values-prod-images.yaml`, and the Secret `mirro-secrets` from the cluster repository. Secrets never enter this repository.                                       |
| U18 | Serve production at `mirro.upayan.dev`, `api-mirro.upayan.dev`, and `sync-mirro.upayan.dev` | Vercel serves the web app as static files only. The browser calls the API and sync hosts directly. Cloudflare proxies them to Traefik on the k3s cluster. The Vercel `/api` rewrite exists only for evaluator calls.                                                                                      |
| U19 | One issue, one squash-merged pull request                                                   | The branch is `<type>/<issue>-<slug>`. The pull request title is a Conventional Commit with a scope. Its body says `Closes #<n>`. Issues and pull requests carry one `type:*` label. The GitHub Project "Mirro" holds Area, Requirement, Priority, and Status. Merges follow milestone order.             |
| U20 | Deploy every merge to `main` automatically                                                  | Vercel Git integration deploys the web app. CI builds signed images to GHCR. Argo CD Image Updater commits new digests as noodle-cluster. Argo CD syncs the cluster. Every GitHub Action is pinned by SHA.                                                                                                |

No framework is universally best.
Evaluate choices against the agreed workload, maintainability, ecosystem fit, operating cost, and the user's ability to explain them.
The backend-patterns skill contains Node.js examples. Invoking it does not select Node.js for this project.

### Proposed evidence for quality and scale

These are discovery proposals, not approved numeric targets or completed checks.

- Define load profiles separately for one busy board and many active boards.
- Measure latency percentiles, throughput, memory, CPU, and cost under documented conditions.
- Exercise reconnection, process failure, durable recovery, and concurrent edits.
- Check tenant isolation and role enforcement across HTTP and realtime connections.
- Check keyboard access, focus behavior, screen-reader workflows, contrast, and reduced motion.
- Demonstrate canvas performance with a defined object count and reference device.
- Record reproducible tests, benchmark conditions, known limits, and design trade-offs.
- Justify each service boundary and additional language through a concrete requirement.

Generic API conventions must not change the evaluator contract in section 6.
Do not add a version prefix, response envelope, or mandatory pagination that changes its required routes or response shapes.
Design any additional API conventions separately.

## 13. User discovery

Discovery finished on 21 December 2026.
The user's answers resolved these areas:

1. Intended users, primary workflow, and desired product experience.
2. Mandatory scope, optional scope, and bonus priorities.
3. Available time, personal learning goals, and walkthrough confidence.
4. Stack preferences, existing skills, and constraints.
5. Deployment access, budget, and ongoing availability.
6. AI provider access, expected cost, and data handling.
7. Permission matrix, share links, and authentication experience.
8. Offline behavior, conflict examples, undo ownership, and restore behavior.
9. Canvas interactions, visual direction, and supported devices.
10. Comment threads, mentions, and notification delivery.
11. AI progress, failure handling, result presentation, and undo behavior.
12. Acceptance scenarios, performance measurement, and evidence for submission.

Section 12 records the resulting decisions.
The ADRs in [docs/adr](../adr/README.md) record the reasons for the main ones.
Keep organizer requirements separate from user preferences and implementation choices.
