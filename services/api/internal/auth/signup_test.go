package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
)

func TestSignupRejectsReservedSystemDomain(t *testing.T) {
	f := newFixture(t)
	for _, email := range []string{"mirro-ai@mirro.local", "Someone@MIRRO.LOCAL", "eval-owner@eval.mirro.local"} {
		if _, err := f.signupFrom(uniqueIP(), email, "supersecret-password", "Reserved"); !isCode(err, "validation_error") {
			t.Fatalf("%s err=%v", email, err)
		}
	}
	if _, err := f.signupFrom(uniqueIP(), uniqueEmail("notmirro")+".notmirro.local", "supersecret-password", "Allowed"); err != nil {
		t.Fatalf("lookalike domain err=%v", err)
	}
}

func TestSignupLoginAndMe(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("owner")
	password := "supersecret-password"
	signup := f.signup(email, password, "Olive Owner")
	if signup.Body.User.Email != types.Email(email) || signup.Body.User.Name != "Olive Owner" || signup.Body.User.AvatarUrl != nil {
		t.Fatalf("session=%+v", signup.Body)
	}
	if signup.Headers.SetCookie == nil {
		t.Fatal("missing cookie")
	}
	cookie := cookieToken(t, signup.Headers.SetCookie)
	if !strings.HasPrefix(cookie, refreshTokenPrefix) || !strings.Contains(*signup.Headers.SetCookie, "; Path=/api/auth") || !strings.Contains(*signup.Headers.SetCookie, "HttpOnly") || !strings.Contains(*signup.Headers.SetCookie, "Secure") || !strings.Contains(*signup.Headers.SetCookie, "SameSite=Strict") {
		t.Fatalf("cookie=%s", *signup.Headers.SetCookie)
	}
	identity, err := f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken)
	if err != nil {
		t.Fatal(err)
	}
	if identity.UserID.String() != signup.Body.User.Id.String() {
		t.Fatalf("identity=%+v", identity)
	}
	var storedHash []byte
	if err = f.pool.QueryRow(t.Context(), "SELECT token_hash FROM refresh_tokens WHERE session_id = $1", pgUUID(identity.SessionID)).Scan(&storedHash); err != nil {
		t.Fatal(err)
	}
	if string(storedHash) == cookie || string(storedHash) != string(hashToken(cookie)) {
		t.Fatal("refresh token stored unhashed")
	}
	var passwordHash string
	if err = f.pool.QueryRow(t.Context(), "SELECT password_hash FROM users WHERE id = $1", identity.UserID).Scan(&passwordHash); err != nil {
		t.Fatal(err)
	}
	if ok, verifyErr := VerifyPassword(password, passwordHash); verifyErr != nil || !ok {
		t.Fatalf("stored password ok=%v err=%v", ok, verifyErr)
	}
	me, err := f.handler.GetMe(WithIdentity(t.Context(), identity), apigen.GetMeRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	user := me.(apigen.GetMe200JSONResponse)
	if user.Email != types.Email(email) || user.Name != "Olive Owner" {
		t.Fatalf("me=%+v", user)
	}
	ip := uniqueIP()
	login, err := f.login(email, password, ip)
	if err != nil {
		t.Fatal(err)
	}
	loginBody, _ := sessionToken(t, login)
	if loginBody.AccessToken == signup.Body.AccessToken {
		t.Fatal("access token reused")
	}
	_, err = f.login(email, "wrong-password", uniqueIP())
	if !isCode(err, "invalid_credentials") {
		t.Fatalf("wrong password err=%v", err)
	}
	_, err = f.login(uniqueEmail("missing"), password, uniqueIP())
	if !isCode(err, "invalid_credentials") {
		t.Fatalf("missing user err=%v", err)
	}
	if _, err = f.handler.Signup(t.Context(), apigen.SignupRequestObject{}); !isCode(err, "validation_error") {
		t.Fatalf("nil body err=%v", err)
	}
	duplicate := apigen.SignupInput{Email: types.Email(email), Password: password, Name: "Other"}
	_, err = f.handler.Signup(WithRequest(t.Context(), httptest.NewRequest(http.MethodPost, "/api/auth/signup", nil)), apigen.SignupRequestObject{Body: &duplicate})
	if !isCode(err, "email_taken") {
		t.Fatalf("duplicate err=%v", err)
	}
	if _, err = f.login(email, password, ip); err != nil {
		// The same IP reaches the limit only after ten attempts, so this stays valid.
		t.Fatal(err)
	}
}

func TestLoginWithNullPassword(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("github")
	if _, err := db.New(f.pool).CreateUser(t.Context(), db.CreateUserParams{Email: email, Name: "GitHub User"}); err != nil {
		t.Fatal(err)
	}
	_, err := f.login(email, "any-password-123", uniqueIP())
	if !isCode(err, "invalid_credentials") {
		t.Fatalf("err=%v", err)
	}
}

func TestLoginRateLimit(t *testing.T) {
	f := newFixture(t)
	password := "supersecret-password"
	ipEmail := uniqueEmail("ip-limit")
	f.signup(ipEmail, password, "IP Limit")
	ip := uniqueIP()
	for range 10 {
		if _, err := f.login(ipEmail, "wrong-password", ip); !isCode(err, "invalid_credentials") {
			t.Fatalf("ip attempt err=%v", err)
		}
	}
	if _, err := f.login(ipEmail, password, ip); !isCode(err, "rate_limited") {
		t.Fatalf("ip limit err=%v", err)
	}
	email := uniqueEmail("email-limit")
	home := uniqueIP()
	if _, err := f.signupFrom(home, email, password, "Email Limit"); err != nil {
		t.Fatal(err)
	}
	for range 10 {
		if _, err := f.login(email, "wrong-password", uniqueIP()); !isCode(err, "invalid_credentials") {
			t.Fatalf("email attempt err=%v", err)
		}
	}
	if _, err := f.login(email, password, uniqueIP()); !isCode(err, "rate_limited") {
		t.Fatalf("email limit err=%v", err)
	}
	// Guesses from other addresses do not lock the owner out of an address they used before.
	if _, err := f.login(email, password, home); err != nil {
		t.Fatalf("known address login err=%v", err)
	}
}

func TestSignupIdempotentReplay(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("replay")
	password := "supersecret-password"
	key := uuid.NewString()
	body := apigen.SignupInput{Email: types.Email(email), Password: password, Name: "Replay User"}
	newRequest := func(input apigen.SignupInput, idempotencyKey string) apigen.SignupRequestObject {
		params := apigen.SignupParams{}
		if idempotencyKey != "" {
			id, err := uuid.Parse(idempotencyKey)
			if err != nil {
				t.Fatal(err)
			}
			params.IdempotencyKey = &id
		}
		return apigen.SignupRequestObject{Params: params, Body: &input}
	}
	ctx := functionContext(t)
	first, err := f.handler.Signup(ctx(), newRequest(body, key))
	if err != nil {
		t.Fatal(err)
	}
	firstTyped := first.(apigen.Signup201JSONResponse)
	second, err := f.handler.Signup(ctx(), newRequest(body, key))
	if err != nil {
		t.Fatal(err)
	}
	replayed, ok := second.(signupResponse)
	if !ok || !replayed.replayed {
		t.Fatalf("second=%T", second)
	}
	if replayed.body.AccessToken != firstTyped.Body.AccessToken || replayed.body.User.Id != firstTyped.Body.User.Id {
		t.Fatalf("replayed=%+v first=%+v", replayed.body, firstTyped.Body)
	}
	recorder := httptest.NewRecorder()
	if err = replayed.VisitSignupResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Header().Get("Idempotent-Replayed") != "true" || recorder.Code != http.StatusCreated {
		t.Fatalf("status=%d headers=%v", recorder.Code, recorder.Header())
	}
	if cookieToken(t, replayed.cookie) == cookieToken(t, firstTyped.Headers.SetCookie) {
		t.Fatal("replay reused refresh cookie")
	}
	var sessions, tokens int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM sessions").Scan(&sessions); err != nil || sessions != 1 {
		t.Fatalf("sessions=%d err=%v", sessions, err)
	}
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM refresh_tokens").Scan(&tokens); err != nil || tokens != 2 {
		t.Fatalf("tokens=%d err=%v", tokens, err)
	}
	if _, err = f.handler.Signup(ctx(), newRequest(apigen.SignupInput{Email: types.Email(email), Password: password, Name: "Different"}, key)); !isCode(err, "idempotency_key_mismatch") {
		t.Fatalf("mismatch err=%v", err)
	}
	if _, err = f.handler.Signup(ctx(), newRequest(body, uuid.NewString())); !isCode(err, "email_taken") {
		t.Fatalf("new key err=%v", err)
	}
	var userID uuid.UUID
	if err = f.pool.QueryRow(t.Context(), "SELECT id FROM users WHERE email = $1", email).Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.pool.Exec(t.Context(), "UPDATE sessions SET revoked_at = now() WHERE user_id = $1", userID); err != nil {
		t.Fatal(err)
	}
	third, err := f.handler.Signup(ctx(), newRequest(body, key))
	if err != nil {
		t.Fatal(err)
	}
	if noCookie := third.(signupResponse); noCookie.cookie != nil {
		t.Fatal("replay issued a cookie for a revoked session")
	}
}

func functionContext(t *testing.T) func() context.Context {
	t.Helper()
	return func() context.Context {
		r := httptest.NewRequest(http.MethodPost, "/api/auth/signup", nil)
		return WithRequest(t.Context(), r)
	}
}

func TestUserAvatarOnlyAcceptsHTTPS(t *testing.T) {
	f := newFixture(t)
	signup := f.signup(uniqueEmail("avatar"), "supersecret-password", "Avatar User")
	userID := signup.Body.User.Id
	for _, tc := range []struct {
		value string
		want  bool
	}{
		{"https://avatars.githubusercontent.com/u/1", true},
		{"http://avatars.githubusercontent.com/u/1", false},
		{"javascript:alert(1)", false},
		{"https://user:pass@example.com/a.png", false},
		{"https:///missing-host", false},
		{"://bad", false},
	} {
		if _, err := f.pool.Exec(t.Context(), "UPDATE users SET avatar_url = $2 WHERE id = $1", userID, tc.value); err != nil {
			t.Fatal(err)
		}
		user, err := f.service.GetMe(t.Context(), userID)
		if err != nil {
			t.Fatal(err)
		}
		if tc.want && (user.AvatarUrl == nil || *user.AvatarUrl != tc.value) {
			t.Fatalf("value %q got %v", tc.value, user.AvatarUrl)
		}
		if !tc.want && user.AvatarUrl != nil {
			t.Fatalf("value %q accepted", tc.value)
		}
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE users SET avatar_url = NULL WHERE id = $1", userID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.GetMe(t.Context(), uuid.New()); !isCode(err, "unauthenticated") {
		t.Fatalf("missing user err=%v", err)
	}
}

func TestSignupRecordsClientDetails(t *testing.T) {
	f := newFixture(t)
	r := httptest.NewRequest(http.MethodPost, "/api/auth/signup", nil)
	r.Header.Set("User-Agent", strings.Repeat("a", 1000))
	r.Header.Set("X-Forwarded-For", "198.51.100.77")
	r.RemoteAddr = "203.0.113.5:1234"
	body := apigen.SignupInput{Email: types.Email(uniqueEmail("meta")), Password: "supersecret-password", Name: "Meta"}
	response, err := f.handler.Signup(WithRequest(t.Context(), r), apigen.SignupRequestObject{Body: &body})
	if err != nil {
		t.Fatal(err)
	}
	_ = response
	var agent string
	var ip *string
	if err = f.pool.QueryRow(t.Context(), "SELECT user_agent, host(ip) FROM sessions").Scan(&agent, &ip); err != nil {
		t.Fatal(err)
	}
	if len(agent) != 512 || ip == nil || *ip != "203.0.113.5" {
		t.Fatalf("agent=%d ip=%v", len(agent), ip)
	}
}

func TestClientIPAndTruncate(t *testing.T) {
	for _, tc := range []struct {
		remote, xff, want string
	}{
		{"198.51.100.1:443", "", "198.51.100.1"},
		{"198.51.100.1:443", "203.0.113.9, 10.0.0.1", "198.51.100.1"},
		{"198.51.100.1:443", "not-an-ip", "198.51.100.1"},
		{"198.51.100.1", "", "198.51.100.1"},
		{"garbage", "", ""},
	} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.RemoteAddr = tc.remote
		if tc.xff != "" {
			r.Header.Set("X-Forwarded-For", tc.xff)
		}
		if got := ClientIP(r); got != tc.want {
			t.Errorf("remote=%q xff=%q got=%q", tc.remote, tc.xff, got)
		}
	}
	if got := truncateUserAgent("bad\xff" + strings.Repeat("x", 600)); len(got) != 512 || strings.ContainsRune(got, '\uFFFD') {
		t.Fatalf("truncated len=%d", len(got))
	}
}

func TestSignupRateLimitPerAddress(t *testing.T) {
	f := newFixture(t)
	ip := uniqueIP()
	for range signupIPLimit {
		if err := f.service.checkSignupLimit(t.Context(), ip); err != nil {
			t.Fatal(err)
		}
	}
	email := uniqueEmail("signup-limit")
	if _, err := f.signupFrom(ip, email, "supersecret-password", "Limited"); !isCode(err, "rate_limited") {
		t.Fatalf("limited signup err=%v", err)
	}
	if _, err := db.New(f.pool).GetUserByEmail(t.Context(), email); err == nil {
		t.Fatal("rate limited signup created a user")
	}
	if _, err := f.signupFrom(uniqueIP(), email, "supersecret-password", "Other Address"); err != nil {
		t.Fatalf("other address err=%v", err)
	}
}
