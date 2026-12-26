# Security architecture

This page gives an overview of the Mirro security design.
The [threat model](../security/threat-model.md) holds the full list of assets, boundaries, controls, and tests.

## Authentication and tokens

The API issues two tokens for a browser session.

- The access token is an EdDSA JWT signed with an Ed25519 key, valid for 10 minutes by default.
  Claims are `sub`, `sid`, `iat`, `exp`, and `iss=mirro`.
  The browser holds it in memory only.
  `MIRRO_ACCESS_TOKEN_KEY` holds the base64-encoded private key PEM on one line.
  `MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY` lets a key rotation keep old tokens valid until they expire.
- The refresh token is an opaque `mrr_` value of 32 random bytes.
  Postgres stores only its SHA-256 hash.
  It sits in the `mirro_refresh` cookie with `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/auth`, and a 30-day sliding lifetime.
  A session has a 90-day absolute lifetime.

Refresh rotates the token in one transaction.
If the same rotated token arrives again within 30 seconds, the API returns a new access token for the same session.
It leaves the cookie alone, so concurrent tab refreshes stay safe.
Reuse after the grace window revokes the session.
Logout revokes the session and publishes `session.revoked` through the outbox.
Refresh and logout require an allowed `Origin`, or they return 403 `csrf_origin_mismatch`.

The resolver accepts a bearer JWT with three dot-separated segments, or an `mro_` API token.
It reads the session row on every request, so a revoked or expired session fails at once.
GitHub sign-in links to an existing account when the verified GitHub email matches.
Password signup does not verify email, so the link removes the password and revokes every earlier session.
Google sign-in follows the same rule when the Google `id_token` reports a verified email that Google owns.
Google owns a Gmail address and an address in a Workspace domain, which the `hd` claim names.
For any other address, a former owner of the mailbox can still hold a verified Google account, so the API does not link by that email.
A link never replaces a Google subject that the account already holds.
A signup replay fails after a link removes the password.
When a person denies Google consent, the callback clears the state cookie and redirects to the sign-in page.
The API checks the `id_token` signature, issuer, and audience before it reads the email.
A returning Google user matches by the stable `google_sub` value, so a changed Google email still finds the same account.
One account can hold both a GitHub link and a Google link.
Roles never appear in access tokens. `authz.Authorize` reads the membership rows for each board request.
The web client refreshes when the token has 60 seconds or less left, retries one `token_expired` response, and coordinates refresh across tabs with `navigator.locks` and `BroadcastChannel`.
A Vercel preview is cross-site to the API, so the Strict refresh cookie does not flow. Previews keep the access token in memory only.

Passwords use argon2id with 64 MiB memory, three iterations, and two threads.
Login is limited to 10 attempts per 10 minutes per IP and per email and always returns `invalid_credentials` for a bad login.
The per-email limit skips an IP where the account signed up or signed in during the last 30 days.
Signup is limited to 60 attempts per minute per IP.
Each API process runs at most two password hashes at a time. A request that waits more than 2 seconds for a slot gets `service_unavailable`.
Signup and login write no plaintext password.
Signup rejects the reserved `mirro.local` domain and its subdomains. System accounts such as Mirro AI and eval accounts use them. Seeding removes any password, GitHub link, or Google link from a system account.

## Realtime tickets

The API issues a board ticket for 60 seconds with HS256 and `MIRRO_REALTIME_TICKET_SECRET`.
Claims are `sub`, `sid`, `bid`, `caps`, `name`, `color`, `scope`, `exp`, and `jti`.
`caps` holds the capability names from `catalog/capabilities.yaml` for the caller's role.
A notifications ticket has `scope=notifications` and no board id.
Sync verifies the signature, expiry, scope, board id, and `board.read` on connect.
It checks the capability for each frame. A connection needs `board.edit` to send sync step 2 or update frames.
A read-only connection gets an `error` event with `code=read_only`, and the 20th dropped frame closes the socket with 4403.
Awareness must carry `user.id` equal to ticket `sub`. Sync removes a connection's awareness states when it leaves.

Sync checks `Origin` before the upgrade against `MIRRO_ALLOWED_ORIGINS` and the anchored `MIRRO_ALLOWED_ORIGIN_PATTERN`.
A mismatch returns HTTP 403.
Sync forwards board events and user notifications as tag 100 frames.
The API publishes `session.revoked` on `mirro:sessions`, but nothing subscribes to that channel on `main` yet.
The socket keeps the capabilities from its ticket until it reconnects.
A reconnect needs a fresh ticket, and the API refuses to issue one for a removed member or a revoked session.

## Authorization

Every board handler calls `authz.Authorize(ctx, userID, boardID, capability)`.
The query picks the `board_members` role first, then the `workspace_members` role.
A missing row returns 404 so non-members cannot probe board ids.
A member without the capability gets 403.
The API returns the caller's `role` and `capabilities` on workspace and board responses.
The web app enables controls from that list only.

Workspace and board member changes lock owner rows before they count owners, so the last owner cannot be removed.
Share-link accept upserts `board_members` and never downgrades an existing higher role.
Sync never reads roles from Postgres. It receives capabilities in the ticket and enforces them.

## Network and process boundaries

Rate limits and session rows use the client address.
The API reads it from the `MIRRO_CLIENT_IP_HEADER` header only when the socket peer has a private, loopback or link-local address.
Production sets `CF-Connecting-IP`, because Cloudflare overwrites that header and the firewall admits only Cloudflare on 80 and 443.
The API never reads `X-Forwarded-For`.

The Helm chart renders NetworkPolicies with default deny on ingress and egress.

- Traefik reaches the api on 8080 and sync on 8080.
- Only the api and ai-worker reach sync on 50051.
- Only the ai-worker reaches the api internal port 8081, which requires `X-Mirro-Internal-Token`.
- The api, sync, and worker reach Postgres on 5432 and Valkey on 6379 as needed.
- KEDA reaches Valkey on 6379.
- Only the api and worker may connect to the internet on TCP 443.
- Only the monitoring namespace may scrape port 9090.

All containers run as non-root with a read-only root file system, no added capabilities, a `RuntimeDefault` seccomp profile, and `allowPrivilegeEscalation: false`.
The api and sync images run from distroless bases. The worker runs as user 10001 with an emptyDir for model files.
Pod templates disable automount of the service account token.

The API sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: no-store` on responses.
CORS echoes only an allowed origin, sends `Allow-Credentials: true`, and caches preflight for 600 seconds.
The web app sets a Content Security Policy, a strict referrer policy, `X-Content-Type-Options`, and a `Permissions-Policy` that allows only the microphone for its own origin.
ESLint bans `dangerouslySetInnerHTML`. Comment bodies render as text nodes. Avatar URLs must use `https:`.
Each open board keeps a local replica in IndexedDB, named by user and board. Sign-out deletes every replica. A deleted board or lost access deletes that board's replica.

## Resource limits

- JSON request bodies: 1 MiB.
- Voice multipart requests: 2.5 MiB, with an audio file of at most 2 MiB.
- Server timeouts: read header 5 s, read 15 s, write 30 s, idle 120 s.
- Sync WebSocket: 2 MiB frame limit, 200 messages per second, 30-second ping, 75-second pong timeout.
- AI jobs: 10 per board per 10 minutes, at most 40 created objects.
- Board size: 20,000 objects, then 409 `board_full`.
- Eval hooks: 10 requests per 10 minutes per IP and 24-hour tokens. Eval accounts use the reserved `eval.mirro.local` domain. Hourly cleanup deletes eval workspaces, eval accounts and their tokens after 48 hours. It never matches workspaces by name.
- Postgres: pool size 10 and `statement_timeout=5000`.

## Secrets

The repository contains no secret values.
Local secrets come from `make env`, which writes the gitignored `.env` with random values from `openssl` and one-line base64 Ed25519 keys.
Production secrets live in SOPS in the cluster repository and are projected into the `mirro-secrets` Secret.
The Helm chart reads that Secret and never renders secret values.
gitleaks runs in pre-commit and in the CI security job over full history.

## Related

- [Threat model](../security/threat-model.md)
- [Roles](../reference/roles.md)
- [Realtime protocol](../reference/realtime-protocol.md)
- [Configuration](../reference/configuration.md)
- [ADR 0012](../adr/0012-access-refresh-token-model.md)
- [ADR 0008](../adr/0008-secrets-in-cluster-repo.md)
