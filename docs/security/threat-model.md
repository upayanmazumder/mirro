# Threat model

This page lists what Mirro protects, where trust changes, and which risks matter most.
Each of the 12 security controls names the code that enforces it and the test that proves it.
Update this page in the same pull request as any change to auth, roles, the protocol, or the deployment.

- Last reviewed: 2026-12-21
- Related: [security architecture](../architecture/security.md), [roles](../reference/roles.md), [realtime protocol](../reference/realtime-protocol.md), [ADR 0012](../adr/0012-access-refresh-token-model.md), [ADR 0008](../adr/0008-secrets-in-cluster-repo.md)

## Scope

This model covers the production deployment and the code in this repository:

- The web app on Vercel at `mirro.upayan.dev`.
- The API, the sync servers, and the AI worker on the k3s cluster.
- Postgres and Valkey for each release.
- The CI and image pipeline, and the Argo CD deploy chain.

It does not cover the cluster platform itself (Traefik, Argo CD, KEDA, node hardening) or Cloudflare.
The cluster repository documents those parts.

## Assets

| Asset                        | Where it lives                                                | Why it matters                                               |
| ---------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------ |
| Board content                | Yjs snapshots, updates, and versions in Postgres, sync memory | The main user data. Loss or leak harms every member.         |
| Comments and mentions        | `comment_threads`, `comments`, `notifications`                | Private discussion between members.                          |
| Memberships and roles        | `workspace_members`, `board_members`, `share_links`           | They decide every access check.                              |
| Accounts and password hashes | `users`                                                       | Account takeover gives access to every board of the user.    |
| Sessions and refresh tokens  | `sessions`, `refresh_tokens` (hashes), `mirro_refresh` cookie | A stolen refresh token keeps a session alive for 30 days.    |
| Access tokens and tickets    | Browser memory, `Authorization` headers, WebSocket URLs       | Short-lived proof of identity for HTTP and realtime.         |
| Eval API tokens              | `api_tokens` (hashes)                                         | Bearer access to eval boards for 24 hours.                   |
| Service secrets              | Secret `mirro-secrets`, from SOPS in the cluster repo         | Signing keys, the internal token, OAuth and LLM credentials. |
| Voice uploads                | `ai_job_blobs` until the job ends                             | Recorded speech of a user.                                   |
| Service availability         | Cluster pods, Vercel project                                  | The live link must work for evaluators until 31 January.     |
| Images and the deploy chain  | GHCR, `values-prod-images.yaml`, Argo CD                      | A bad image runs with access to every secret above.          |

## Threat sources

- An anonymous internet user who calls the public API, the WebSocket endpoint, or the eval hooks.
- A signed-in user who tries to reach boards outside their membership or above their role.
- A board member who writes text that targets the AI facilitator.
- A malicious page in the same browser that tries cross-site requests or WebSocket connections.
- A compromised dependency, GitHub Action, or base image.
- An accidental leak by a contributor, for example a committed `.env` file.

## Trust boundaries

```mermaid
flowchart LR
  Browser -- HTTPS --> Vercel[Vercel static files]
  Browser -- "HTTPS /api (B1)" --> API
  Browser -- "WSS ticket (B2)" --> Sync
  API -- "gRPC BoardSync (B3)" --> Sync
  Worker[AI worker] -- "HTTP /internal (B4)" --> API
  Worker -- "gRPC BoardSync (B3)" --> Sync
  Worker -- "HTTPS (B5)" --> LLM[LLM provider]
  API -- "HTTPS OAuth (B5)" --> GitHub
  API --- Data[(Postgres and Valkey)]
  Sync --- Data
  Worker --- Data
  CI[GitHub Actions] -- "push and sign (B6)" --> GHCR
  GHCR -- digest --> Updater[Image Updater]
  Updater -- "commit (B6)" --> Repo[Mirro repo]
  Repo --> Argo[Argo CD]
```

| ID  | Boundary                           | What crosses it                                | Check at the boundary                                                                   |
| --- | ---------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| B1  | Browser or evaluator to the API    | Requests with a bearer token or refresh cookie | Auth resolver, OpenAPI request validation, `authz.Authorize`, rate limits, body limits  |
| B2  | Browser to sync over WebSocket     | Yjs sync, awareness, and event frames          | `Origin` allowlist, ticket signature and scope, `caps` per frame, frame and rate limits |
| B3  | API and worker to sync over gRPC   | Board mutations, changesets, version calls     | Cluster-internal port 50051 only. Callers pass the acting user and an origin.           |
| B4  | Worker to the internal API         | Job state, results, audio, AI comment threads  | Separate port 8081 that only the worker may reach, `X-Mirro-Internal-Token`             |
| B5  | Cluster to the internet            | LLM calls, model downloads, GitHub OAuth       | NetworkPolicy allows 443 egress only from the API and the worker                        |
| B6  | CI and Image Updater to production | Images, signatures, digest commits             | Actions pinned by SHA, cosign keyless signatures, Trivy, rulesets on `main`             |

## Controls

| #   | Control                                    | Enforced by                                                                                                                                                                                                                                                                                                     | Test                                                                                                                                                                                                             |
| --- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Object-level authorization                 | Every board handler calls `authz.Authorize`. Non-members get 404. Members without the capability get 403. Sync checks ticket `caps` on connect and on each frame.                                                                                                                                               | `TestRoleMatrixAcrossRoutes`, `TestObjectRoleMatrix`, Rust `tests/ws.rs`                                                                                                                                         |
| 2   | Drop WebSocket writes from read-only roles | Sync drops sync step 2 and update frames from commenters and viewers, replies `read_only`, and closes with 4403 after 20 drops.                                                                                                                                                                                 | Rust integration test `tests/ws.rs`                                                                                                                                                                              |
| 3   | Tokens                                     | Access tokens in memory only. Refresh cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`. Refresh and logout check `Origin`. Reuse after the grace window revokes the session.                                                                                                                          | `TestRefreshRotation`, `TestRefreshReuseRevokesSession`, `TestRefreshConcurrentGrace`, `TestCSRFOriginRejected` (I09)                                                                                            |
| 4   | Passwords                                  | argon2id (m=64 MiB, t=3, p=2). Login limited to 10 attempts per 10 minutes per IP and per email. One generic error, `invalid_credentials`.                                                                                                                                                                      | `TestLoginRateLimit` (I09)                                                                                                                                                                                       |
| 5   | Tickets                                    | HS256 ticket valid for 60 seconds and one board. Sync checks `Origin` against the allowlist before the upgrade.                                                                                                                                                                                                 | Rust `ticket` tests                                                                                                                                                                                              |
| 6   | Eval hooks                                 | Routes exist only when `MIRRO_EVAL_HOOKS_ENABLED` is set. 60 requests per minute per IP. Eval users have no passwords. Tokens expire after 24 hours. Hourly cleanup deletes eval workspaces older than 48 hours.                                                                                                | `TestEvalSessionDisabled`, `TestEvalCleanup`                                                                                                                                                                     |
| 7   | Prompt injection                           | Board text goes only in the user message. Output must match a strict schema. The model has no tools. A job creates at most 40 objects, updates only selected ids, and adds at most 12 comments.                                                                                                                 | `test_malicious_sticky_cannot_touch_unselected`                                                                                                                                                                  |
| 8   | XSS                                        | ESLint bans `dangerouslySetInnerHTML`. Comment bodies render as text nodes. Avatar URLs must use `https:`. `vercel.json` sets CSP, `Referrer-Policy`, `X-Content-Type-Options`, and `Permissions-Policy`. The API sends `Cache-Control: no-store` on authenticated responses.                                   | ESLint `no-restricted-syntax` rule in `make web-check` (I17). A web unit test reads `apps/web/vercel.json` and checks every security header (I17). The API user tests check that avatar URLs use `https:` (I09). |
| 9   | Resource limits                            | JSON bodies 1 MiB, voice uploads 2.5 MiB. Server timeouts: read header 5 s, read 15 s, write 30 s, idle 120 s. 10 AI jobs per board per 10 minutes. 20,000 objects per board (409 `board_full`). Postgres `statement_timeout=5000`, pool size 10. WebSocket frames 2 MiB, 200 messages per second (close 4429). | `TestBodyLimit`, `TestServerTimeouts`, `TestBoardFull`, `TestAIJobRateLimit`. Frame size and message rate cases in Rust `tests/ws.rs`.                                                                           |
| 10  | Secrets                                    | Secrets live only in SOPS in the cluster repo. gitleaks runs in pre-commit and in CI.                                                                                                                                                                                                                           | `gitleaks git --staged` (lefthook, I03), CI `security` job full-history scan (I04)                                                                                                                               |
| 11  | Egress                                     | NetworkPolicies allow 443 egress to the internet only from the API (GitHub OAuth) and the worker (LLM and model downloads). User input never becomes a URL.                                                                                                                                                     | helm-unittest cases for the NetworkPolicies in `deploy/helm/mirro/tests` (I30)                                                                                                                                   |
| 12  | Supply chain                               | Actions pinned by SHA, images pinned by digest. Dependabot, osv-scanner, govulncheck, cargo-deny, Trivy, and cosign signatures.                                                                                                                                                                                 | CI `actions` job (actionlint, zizmor) and `security` job (I04), `images.yml` Trivy gate (I29)                                                                                                                    |

The supply-chain policy accepts maintenance advisory `RUSTSEC-2026-0215` because yrs 0.28 still requires smallstr and has no replacement release.
OSV also accepts maintenance advisory `RUSTSEC-2026-0543` for chrono, a disabled optional serde_with dependency that appears only in the lockfile.
These OSV exceptions expire on 21 March 2027. Vulnerability checks remain enabled.

## Ranked risks

Rank follows impact times likelihood for the live service during evaluation.

| Rank | Risk                                                                                | Impact | Likelihood | Boundary | Controls |
| ---- | ----------------------------------------------------------------------------------- | ------ | ---------- | -------- | -------- |
| 1    | A user reads or edits a board outside their membership or above their role          | High   | Medium     | B1, B2   | 1, 2, 5  |
| 2    | Anyone floods the open eval hooks and fills the database or the node                | Medium | High       | B1       | 6, 9     |
| 3    | An attacker steals a session through XSS or a leaked token                          | High   | Low        | B1, B2   | 3, 8     |
| 4    | Board text steers the AI to change or delete objects that the user did not select   | Medium | Medium     | B3, B5   | 7        |
| 5    | Large frames, message floods, AI job floods, or huge boards exhaust sync or the API | Medium | Medium     | B1, B2   | 9        |
| 6    | Password guessing or credential stuffing takes over an account                      | High   | Low        | B1       | 4        |
| 7    | A secret leaks when the repository becomes public with its full history             | High   | Low        | B6       | 10       |
| 8    | A compromised action, dependency, or base image reaches production                  | High   | Low        | B6       | 12       |
| 9    | The worker or the API makes requests to an attacker-chosen host                     | Medium | Low        | B5       | 11       |
| 10   | A cross-site page triggers refresh or logout, or opens a WebSocket as the user      | Medium | Low        | B1, B2   | 3, 5     |

## Accepted risks

- **Demo accounts.** The four demo users share the public password `mirro-demo-2026` by design. Anyone can sign in and change the demo boards. The seed job runs on each deploy and creates any missing demo data again.
- **Eval hooks in production.** The flag is on for the evaluation period. Rate limits, the 24-hour token lifetime, and the 48-hour cleanup bound the damage.
- **Open sockets after revocation.** Sync forwards board events but does not change ticket capabilities or close sockets on `session.revoked`. An open socket stays connected until its next reconnect. A reconnect needs a fresh ticket, and the API refuses one for a revoked session or a member who left the board.
- **Model output text.** The schema and the effect bounds limit what a job can change. They cannot stop the model from writing a misleading label or summary.
- **Vercel previews.** Previews are cross-site to the API, so they keep the access token in memory only and ask for sign-in after a reload.
