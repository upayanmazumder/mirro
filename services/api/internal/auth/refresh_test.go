package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func (f *fixture) refreshResult(token, origin string) (apigen.RefreshResponseObject, error) {
	r := requestWithOrigin(http.MethodPost, "/api/auth/refresh", origin, token)
	return f.handler.Refresh(WithRequest(context.Background(), r), apigen.RefreshRequestObject{})
}

func (f *fixture) logout(token, origin string) (apigen.LogoutResponseObject, error) {
	r := requestWithOrigin(http.MethodPost, "/api/auth/logout", origin, token)
	return f.handler.Logout(WithRequest(context.Background(), r), apigen.LogoutRequestObject{})
}

func TestRefreshRotation(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("rotate"), "supersecret-password", "Rotate")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	response, err := f.refreshResult(cookie, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	rotated, ok := response.(apigen.Refresh200JSONResponse)
	if !ok || rotated.Headers.SetCookie == nil {
		t.Fatalf("response %T", response)
	}
	next := cookieToken(t, rotated.Headers.SetCookie)
	if next == cookie {
		t.Fatal("refresh token not rotated")
	}
	if !strings.Contains(*rotated.Headers.SetCookie, "Max-Age=2592000") {
		t.Fatalf("cookie=%s", *rotated.Headers.SetCookie)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+rotated.Body.AccessToken); err != nil {
		t.Fatal(err)
	}
	var rotatedAt, replacedBy *string
	var childHash []byte
	err = f.pool.QueryRow(t.Context(), "SELECT rotated_at::text, replaced_by::text FROM refresh_tokens WHERE token_hash = $1", hashToken(cookie)).Scan(&rotatedAt, &replacedBy)
	if err != nil || rotatedAt == nil || replacedBy == nil {
		t.Fatalf("rotated_at=%v replaced_by=%v err=%v", rotatedAt, replacedBy, err)
	}
	err = f.pool.QueryRow(t.Context(), "SELECT token_hash FROM refresh_tokens WHERE id = $1", *replacedBy).Scan(&childHash)
	if err != nil || string(childHash) != string(hashToken(next)) {
		t.Fatalf("child hash mismatch err=%v", err)
	}
	grace, err := f.refreshResult(cookie, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	graceTyped, ok := grace.(apigen.Refresh200JSONResponse)
	if !ok || graceTyped.Headers.SetCookie != nil {
		t.Fatalf("grace response %+v", grace)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+graceTyped.Body.AccessToken); err != nil {
		t.Fatal(err)
	}
	second, err := f.refreshResult(next, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	if typed := second.(apigen.Refresh200JSONResponse); typed.Headers.SetCookie == nil {
		t.Fatal("second rotation missing cookie")
	}
	var count int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM refresh_tokens").Scan(&count); err != nil || count != 3 {
		t.Fatalf("tokens=%d err=%v", count, err)
	}
}

func TestRefreshReuseRevokesSession(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("reuse"), "supersecret-password", "Reuse")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	identity, err := f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	response, err := f.refreshResult(cookie, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	childCookie := cookieToken(t, response.(apigen.Refresh200JSONResponse).Headers.SetCookie)
	f.now = f.now.Add(reuseGrace + time.Second)
	if _, err = f.refreshResult(cookie, testOrigin); !isCode(err, "session_revoked") {
		t.Fatalf("reuse err=%v", err)
	}
	var revokedAt *string
	if err = f.pool.QueryRow(t.Context(), "SELECT revoked_at::text FROM sessions WHERE id = $1", pgUUID(identity.SessionID)).Scan(&revokedAt); err != nil || revokedAt == nil {
		t.Fatalf("revoked_at=%v err=%v", revokedAt, err)
	}
	var kind, target string
	var payload []byte
	if err = f.pool.QueryRow(t.Context(), "SELECT kind, target, payload FROM outbox").Scan(&kind, &target, &payload); err != nil {
		t.Fatal(err)
	}
	var event apigen.SessionRevokedEvent
	if err = json.Unmarshal(payload, &event); err != nil {
		t.Fatal(err)
	}
	if kind != "publish" || target != sessionRevokedChannel || event.Type != apigen.SessionRevokedEventTypeSessionRevoked || event.Sid.String() != identity.SessionID.String() {
		t.Fatalf("outbox kind=%s target=%s event=%+v", kind, target, event)
	}
	if _, err = f.refreshResult(childCookie, testOrigin); !isCode(err, "session_expired") {
		t.Fatalf("revoked session refresh err=%v", err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); !isCode(err, "session_revoked") {
		t.Fatalf("revoked access err=%v", err)
	}
}

func TestRefreshConcurrentGrace(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("concurrent"), "supersecret-password", "Concurrent")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	const workers = 2
	start := make(chan struct{})
	results := make(chan apigen.RefreshResponseObject, workers)
	errs := make(chan error, workers)
	var group sync.WaitGroup
	for range workers {
		group.Go(func() {
			<-start
			response, err := f.refreshResult(cookie, testOrigin)
			if err != nil {
				errs <- err
				return
			}
			results <- response
		})
	}
	close(start)
	group.Wait()
	close(results)
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	cookies := 0
	sessions := 0
	for response := range results {
		typed := response.(apigen.Refresh200JSONResponse)
		if typed.Headers.SetCookie != nil {
			cookies++
		}
		identity, err := f.service.Resolve(t.Context(), "Bearer "+typed.Body.AccessToken)
		if err != nil {
			t.Fatal(err)
		}
		if sessions == 0 {
			sessions = 1
			if identity.UserID.String() != signup.Body.User.Id.String() {
				t.Fatal("wrong user")
			}
		}
	}
	if cookies != 1 {
		t.Fatalf("cookies=%d", cookies)
	}
	var tokens int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM refresh_tokens").Scan(&tokens); err != nil || tokens != 2 {
		t.Fatalf("tokens=%d err=%v", tokens, err)
	}
}

func TestCSRFOriginRejected(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("csrf"), "supersecret-password", "CSRF")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	for _, origin := range []string{"", "https://evil.example"} {
		if _, err := f.refreshResult(cookie, origin); !isCode(err, "csrf_origin_mismatch") {
			t.Fatalf("refresh origin %q err=%v", origin, err)
		}
		if _, err := f.logout(cookie, origin); !isCode(err, "csrf_origin_mismatch") {
			t.Fatalf("logout origin %q err=%v", origin, err)
		}
	}
	f.service.cfg.AllowedOriginPattern = regexp.MustCompile(`^https://preview[.]example$`)
	if _, err := f.refreshResult(cookie, "https://preview.example"); err != nil {
		t.Fatal(err)
	}
}

func TestLogoutRevokesSession(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("logout"), "supersecret-password", "Logout")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	identity, err := f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	response, err := f.logout(cookie, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitLogoutResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusNoContent || !strings.Contains(recorder.Header().Get("Set-Cookie"), "Max-Age=0") || !strings.HasPrefix(recorder.Header().Get("Set-Cookie"), refreshCookieName+"=;") {
		t.Fatalf("status=%d cookie=%s", recorder.Code, recorder.Header().Get("Set-Cookie"))
	}
	var revokedAt *string
	if err = f.pool.QueryRow(t.Context(), "SELECT revoked_at::text FROM sessions WHERE id = $1", pgUUID(identity.SessionID)).Scan(&revokedAt); err != nil || revokedAt == nil {
		t.Fatalf("revoked_at=%v err=%v", revokedAt, err)
	}
	var count int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE kind = 'publish' AND target = $1", sessionRevokedChannel).Scan(&count); err != nil || count != 1 {
		t.Fatalf("outbox=%d err=%v", count, err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); !isCode(err, "session_revoked") {
		t.Fatalf("access after logout err=%v", err)
	}
	if _, err = f.logout(cookie, testOrigin); err != nil {
		t.Fatalf("second logout err=%v", err)
	}
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox").Scan(&count); err != nil || count != 1 {
		t.Fatalf("duplicate outbox count=%d err=%v", count, err)
	}
	if _, err = f.logout("", testOrigin); !isCode(err, "unauthenticated") {
		t.Fatalf("missing cookie err=%v", err)
	}
	if _, err = f.logout("mrr_unknown", testOrigin); !isCode(err, "unauthenticated") {
		t.Fatalf("unknown cookie err=%v", err)
	}
}

func TestRefreshEdgeCases(t *testing.T) {
	f := newFixture(t)
	if _, err := f.refreshResult("", testOrigin); !isCode(err, "session_expired") {
		t.Fatalf("missing err=%v", err)
	}
	if _, err := f.refreshResult("mrr_unknown", testOrigin); !isCode(err, "session_expired") {
		t.Fatalf("unknown err=%v", err)
	}
	signup := f.signup(uniqueEmail("edge"), "supersecret-password", "Edge")
	cookie := cookieToken(t, signup.Headers.SetCookie)
	if _, err := f.pool.Exec(t.Context(), "UPDATE refresh_tokens SET expires_at = now() - interval '1 hour' WHERE token_hash = $1", hashToken(cookie)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.refreshResult(cookie, testOrigin); !isCode(err, "session_expired") {
		t.Fatalf("expired token err=%v", err)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE refresh_tokens SET expires_at = now() + interval '1 day' WHERE token_hash = $1", hashToken(cookie)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE sessions SET expires_at = now() - interval '1 hour'"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.refreshResult(cookie, testOrigin); !isCode(err, "session_expired") {
		t.Fatalf("expired session err=%v", err)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE sessions SET expires_at = now() + interval '1 day'"); err != nil {
		t.Fatal(err)
	}
	response, err := f.refreshResult(cookie, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	child := cookieToken(t, response.(apigen.Refresh200JSONResponse).Headers.SetCookie)
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM refresh_tokens WHERE token_hash = $1", hashToken(child)).Scan(new(int)); err != nil {
		t.Fatal(err)
	}
	other := f.signup(uniqueEmail("other"), "supersecret-password", "Other")
	otherCookie := cookieToken(t, other.Headers.SetCookie)
	var otherTokenID uuid.UUID
	if err = f.pool.QueryRow(t.Context(), "SELECT id FROM refresh_tokens WHERE token_hash = $1", hashToken(otherCookie)).Scan(&otherTokenID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE refresh_tokens SET replaced_by = $2 WHERE token_hash = $1", hashToken(cookie), otherTokenID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.refreshResult(cookie, testOrigin); !isCode(err, "session_revoked") {
		t.Fatalf("mismatched child err=%v", err)
	}
	if _, err = f.refreshResult(otherCookie, testOrigin); err != nil {
		t.Fatal(err)
	}
}
