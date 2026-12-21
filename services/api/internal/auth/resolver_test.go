package auth

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestExpiredAccessToken(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("expired"), "supersecret-password", "Expired")
	f.now = f.now.Add(f.cfg.AccessTokenTTL + time.Minute)
	if _, err := f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); !isCode(err, "token_expired") {
		t.Fatalf("err=%v", err)
	}
	if _, err := f.refreshResult(cookieToken(t, signup.Headers.SetCookie), testOrigin); err != nil {
		t.Fatalf("refresh after access expiry err=%v", err)
	}
}

func TestResolverBearerPaths(t *testing.T) {
	f := newFixture(t)
	for _, header := range []string{"", "Bearer", "Bearer ", "Basic abc", "Bearer abc", "Bearer a.b.c", "Bearer mro_other"} {
		if _, err := f.service.Resolve(t.Context(), header); !isCode(err, "unauthenticated") {
			t.Fatalf("header %q err=%v", header, err)
		}
	}
	signup := f.signup(uniqueEmail("resolve"), "supersecret-password", "Resolve")
	identity, err := f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if identity.SessionID == uuid.Nil || identity.UserID == uuid.Nil {
		t.Fatalf("identity=%+v", identity)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE sessions SET last_seen_at = now() - interval '2 minutes' WHERE id = $1", pgUUID(identity.SessionID)); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); err != nil {
		t.Fatal(err)
	}
	var first, second time.Time
	if err = f.pool.QueryRow(t.Context(), "SELECT last_seen_at FROM sessions WHERE id = $1", pgUUID(identity.SessionID)).Scan(&first); err != nil {
		t.Fatal(err)
	}
	if time.Since(first) > time.Minute {
		t.Fatalf("last_seen_at not updated: %v", first)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); err != nil {
		t.Fatal(err)
	}
	if err = f.pool.QueryRow(t.Context(), "SELECT last_seen_at FROM sessions WHERE id = $1", pgUUID(identity.SessionID)).Scan(&second); err != nil {
		t.Fatal(err)
	}
	if !second.Equal(first) {
		t.Fatalf("last_seen_at updated twice: %v -> %v", first, second)
	}
	otherUser := uuid.New()
	wrongUserToken, _, err := f.service.tokens.Sign(otherUser, identity.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+wrongUserToken); !isCode(err, "unauthenticated") {
		t.Fatalf("user mismatch err=%v", err)
	}
	missingSessionToken, _, err := f.service.tokens.Sign(identity.UserID, uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+missingSessionToken); !isCode(err, "unauthenticated") {
		t.Fatalf("missing session err=%v", err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE sessions SET expires_at = now() - interval '1 hour' WHERE id = $1", pgUUID(identity.SessionID)); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); !isCode(err, "session_expired") {
		t.Fatalf("expired session err=%v", err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE sessions SET expires_at = now() + interval '1 day', revoked_at = now() WHERE id = $1", pgUUID(identity.SessionID)); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); !isCode(err, "session_revoked") {
		t.Fatalf("revoked session err=%v", err)
	}
}

func TestResolverAPIToken(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("api"), "supersecret-password", "API")
	raw := "mro_" + base64.RawURLEncoding.EncodeToString([]byte(strings.Repeat("k", 32)))
	if _, err := f.pool.Exec(t.Context(), "INSERT INTO api_tokens (user_id, name, token_hash, expires_at) VALUES ($1, 'eval', $2, now() + interval '24 hours')", signup.Body.User.Id, hashToken(raw)); err != nil {
		t.Fatal(err)
	}
	identity, err := f.service.Resolve(t.Context(), "Bearer "+raw)
	if err != nil {
		t.Fatal(err)
	}
	if identity.UserID.String() != signup.Body.User.Id.String() || identity.APITokenID == uuid.Nil || identity.SessionID != uuid.Nil {
		t.Fatalf("identity=%+v", identity)
	}
	var lastUsed *string
	if err = f.pool.QueryRow(t.Context(), "SELECT last_used_at::text FROM api_tokens").Scan(&lastUsed); err != nil || lastUsed == nil {
		t.Fatalf("last_used=%v err=%v", lastUsed, err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE api_tokens SET expires_at = now() - interval '1 hour'"); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+raw); !isCode(err, "unauthenticated") {
		t.Fatalf("expired api token err=%v", err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE api_tokens SET expires_at = now() + interval '1 hour', revoked_at = now()"); err != nil {
		t.Fatal(err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+raw); !isCode(err, "unauthenticated") {
		t.Fatalf("revoked api token err=%v", err)
	}
}
