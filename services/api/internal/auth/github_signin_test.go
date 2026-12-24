package auth

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"golang.org/x/oauth2"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestGithubSignInCreatesUser(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("octocat")
	fake := &fakeGithub{
		user:   githubUser{ID: 424242, Login: "octocat", Name: "Octo Cat", AvatarURL: "https://avatars.githubusercontent.com/u/424242"},
		emails: []githubEmail{{Email: email, Primary: true, Verified: true}, {Email: uniqueEmail("other"), Primary: false, Verified: true}},
	}
	f.enableGithub(fake.start(t))
	start := startGithub(t, f)
	parsed, err := url.Parse(start.location)
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	if parsed.Path != "/login/oauth/authorize" || query.Get("client_id") != "client-id" || query.Get("scope") != "read:user user:email" ||
		query.Get("redirect_uri") != "https://api.mirro.example/api/auth/github/callback" ||
		query.Get("code_challenge_method") != "S256" || query.Get("code_challenge") != oauth2.S256ChallengeFromVerifier(start.verifier) {
		t.Fatalf("authorize url=%s", start.location)
	}
	if !start.cookie.HttpOnly || !start.cookie.Secure || start.cookie.SameSite != http.SameSiteLaxMode || start.cookie.MaxAge != oauthStateTTL || start.cookie.Path != oauthStateCookiePath {
		t.Fatalf("state cookie=%+v", start.cookie)
	}
	recorder, err := completeGithub(t, f, "code-123", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusFound || recorder.Header().Get("Location") != testOrigin+"/auth/callback?next=/" {
		t.Fatalf("callback status=%d location=%s", recorder.Code, recorder.Header().Get("Location"))
	}
	if cleared := findSetCookie(t, recorder.Header().Values("Set-Cookie"), oauthStateCookieName); cleared.MaxAge >= 0 {
		t.Fatalf("state cookie not cleared: %+v", cleared)
	}
	form := fake.formValues()
	if form.Get("code") != "code-123" || form.Get("code_verifier") != start.verifier || form.Get("client_secret") != "client-secret" ||
		form.Get("redirect_uri") != "https://api.mirro.example/api/auth/github/callback" {
		t.Fatalf("token form=%v", form)
	}
	session := githubSession(t, f, recorder)
	if string(session.User.Email) != email {
		t.Fatalf("session user=%+v", session.User)
	}
	if session.User.Name != "Octo Cat" || session.User.AvatarUrl == nil || *session.User.AvatarUrl != "https://avatars.githubusercontent.com/u/424242" {
		t.Fatalf("session user=%+v", session.User)
	}
	var githubID int64
	var name, avatar string
	var noPassword bool
	err = f.pool.QueryRow(t.Context(), "SELECT github_id, name, password_hash IS NULL, avatar_url FROM users WHERE email = $1", email).Scan(&githubID, &name, &noPassword, &avatar)
	if err != nil {
		t.Fatal(err)
	}
	if githubID != 424242 || name != "Octo Cat" || !noPassword || avatar != "https://avatars.githubusercontent.com/u/424242" {
		t.Fatalf("github_id=%d name=%q noPassword=%v avatar=%q", githubID, name, noPassword, avatar)
	}
}

func TestGithubSignInLinksExistingEmail(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("linked")
	password := "supersecret-password"
	signup := f.signup(email, password, "Original Name")
	fake := &fakeGithub{
		user:   githubUser{ID: 999, Login: "linked", Name: "GitHub Name", AvatarURL: "https://avatars.githubusercontent.com/u/999"},
		emails: []githubEmail{{Email: strings.ToUpper(email), Primary: true, Verified: true}},
	}
	f.enableGithub(fake.start(t))
	start := startGithub(t, f)
	recorder, err := completeGithub(t, f, "code", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	session := githubSession(t, f, recorder)
	if session.User.Id != signup.Body.User.Id {
		t.Fatalf("linked user=%s want %s", session.User.Id, signup.Body.User.Id)
	}
	var githubID int64
	var name, storedEmail string
	var noPassword bool
	err = f.pool.QueryRow(t.Context(), "SELECT github_id, name, email, password_hash IS NULL FROM users WHERE email = $1", email).Scan(&githubID, &name, &storedEmail, &noPassword)
	if err != nil {
		t.Fatal(err)
	}
	if githubID != 999 || name != "Original Name" || storedEmail != email || !noPassword {
		t.Fatalf("github_id=%d name=%q email=%q noPassword=%v", githubID, name, storedEmail, noPassword)
	}
	if _, err = f.login(email, password, uniqueIP()); !isCode(err, "invalid_credentials") {
		t.Fatalf("password login after link err=%v", err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); err == nil {
		t.Fatal("session from before the link still resolves")
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+session.AccessToken); err != nil {
		t.Fatalf("github session err=%v", err)
	}
	var users int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE github_id = 999").Scan(&users); err != nil || users != 1 {
		t.Fatalf("users=%d err=%v", users, err)
	}
}

func githubSession(t *testing.T, f *fixture, recorder *httptest.ResponseRecorder) apigen.Session {
	t.Helper()
	refresh := findSetCookie(t, recorder.Header().Values("Set-Cookie"), refreshCookieName)
	response, err := f.refreshResult(refresh.Value, testOrigin)
	if err != nil {
		t.Fatal(err)
	}
	typed, ok := response.(apigen.Refresh200JSONResponse)
	if !ok {
		t.Fatalf("response %T", response)
	}
	return typed.Body
}
