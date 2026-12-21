# ADR 0012: Use short access tokens in memory and rotating refresh cookies

The browser holds a 10-minute access token in memory only.
A rotating refresh token lives in an `HttpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`.
Reuse of a rotated refresh token revokes the whole session.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0010](0010-client-rendered-spa.md), [ADR 0011](0011-transactional-outbox.md), [threat model](../security/threat-model.md), [security](../architecture/security.md)

## Context

The web app is a static SPA on `mirro.upayan.dev`. It calls `api-mirro.upayan.dev` and `sync-mirro.upayan.dev`, which are same-site.
Users keep several tabs open, so refreshes can race.
The sync server must authorize WebSocket connections without a database call per frame.
The evaluator needs bearer tokens for four roles.
Role changes must apply at once.

## Decision

- **Access token:** an EdDSA (Ed25519) JWT with `sub`, `sid`, `iat`, `exp`, and `iss=mirro`. It is valid for 10 minutes. The browser keeps it in memory only. The verifier also accepts one previous public key, for rotation.
- **Refresh token:** `mrr_` plus 32 random bytes. The database stores only its SHA-256. The cookie is `mirro_refresh` with `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`.
- **Session:** a 90-day absolute expiry. The refresh token slides for 30 days.
- **Refresh** runs in one transaction with the token row locked:
  - A valid, unrotated token gets a child token and a new access token.
  - A token rotated less than 30 seconds ago, whose child is not revoked, gets a new access token with no `Set-Cookie`. This makes concurrent tab refreshes safe.
  - A token rotated longer ago revokes the session and publishes `session.revoked`.
- Refresh and logout require an allowed `Origin`. A mismatch returns 403 `csrf_origin_mismatch`.
- Roles are never in tokens. `authz` reads the database on every request.
- **Realtime ticket:** a separate HS256 JWT valid for 60 seconds and one board. It carries the capabilities that `authz` computed. Sync applies `membership.changed` and `session.revoked` events to open connections.
- **API tokens:** `mro_` plus 32 random bytes, hashed at rest, valid for 24 hours. Only eval sessions create them.
- The web client refreshes in a single flight per tab and across tabs with `navigator.locks`. It shares the new token through `BroadcastChannel`.

## Consequences

- Script injection cannot read the refresh token. A stolen access token works for at most 10 minutes.
- The cookie flows only to `/api/auth`, so other routes have no CSRF surface. The two cookie routes check `Origin`.
- A replayed refresh token after its grace window ends the session for the thief and the user.
- A page reload costs one refresh call before the first API call.
- Vercel previews are cross-site, so the cookie does not flow. Previews ask for sign-in after a reload.
- A missed `session.revoked` message leaves a socket open only until its next reconnect, which needs a fresh ticket.

## Alternatives rejected

- **A long-lived JWT in `localStorage`.** Any XSS can read and exfiltrate it, and it cannot be revoked before expiry.
- **A session cookie on every API route.** Every write route then needs CSRF protection. The WebSocket and the evaluator also need a bearer path.
- **Roles inside the access token.** A role change would wait for token expiry.
- **Refresh tokens with no rotation.** A stolen token stays valid for 30 days with no detection.
