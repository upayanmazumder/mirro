package auth

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"golang.org/x/oauth2"
)

func TestGoogleSignInCreatesUser(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("ada")
	fake := &fakeGoogle{user: googleUser{Sub: "108000000000000000001", Email: email, EmailVerified: true, Name: "Ada Lovelace", Picture: "https://lh3.googleusercontent.com/a/ada"}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	parsed, err := url.Parse(start.location)
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	if parsed.Path != "/o/oauth2/v2/auth" || query.Get("client_id") != googleTestClientID || query.Get("scope") != "openid email profile" ||
		query.Get("redirect_uri") != "https://api.mirro.example/api/auth/google/callback" ||
		query.Get("code_challenge_method") != "S256" || query.Get("code_challenge") != oauth2.S256ChallengeFromVerifier(start.verifier) {
		t.Fatalf("authorize url=%s", start.location)
	}
	if !start.cookie.HttpOnly || !start.cookie.Secure || start.cookie.SameSite != http.SameSiteLaxMode || start.cookie.MaxAge != oauthStateTTL || start.cookie.Path != googleStateCookiePath {
		t.Fatalf("state cookie=%+v", start.cookie)
	}
	recorder, err := completeGoogle(t, f, "code-123", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusFound || recorder.Header().Get("Location") != testOrigin+"/auth/callback?next=/" {
		t.Fatalf("callback status=%d location=%s", recorder.Code, recorder.Header().Get("Location"))
	}
	if cleared := findSetCookie(t, recorder.Header().Values("Set-Cookie"), oauthStateCookieName); cleared.MaxAge >= 0 || cleared.Path != googleStateCookiePath {
		t.Fatalf("state cookie not cleared: %+v", cleared)
	}
	form := fake.formValues()
	if form.Get("code") != "code-123" || form.Get("code_verifier") != start.verifier || form.Get("client_secret") != "google-client-secret" ||
		form.Get("redirect_uri") != "https://api.mirro.example/api/auth/google/callback" {
		t.Fatalf("token form=%v", form)
	}
	session := oauthSession(t, f, recorder)
	if string(session.User.Email) != email || session.User.Name != "Ada Lovelace" ||
		session.User.AvatarUrl == nil || *session.User.AvatarUrl != "https://lh3.googleusercontent.com/a/ada" {
		t.Fatalf("session user=%+v", session.User)
	}
	var sub string
	var noPassword bool
	err = f.pool.QueryRow(t.Context(), "SELECT google_sub, password_hash IS NULL FROM users WHERE email = $1", email).Scan(&sub, &noPassword)
	if err != nil {
		t.Fatal(err)
	}
	if sub != "108000000000000000001" || !noPassword {
		t.Fatalf("google_sub=%q noPassword=%v", sub, noPassword)
	}
}

func TestGoogleSignInLinksPasswordUser(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("linked")
	password := "supersecret-password"
	signup := f.signup(email, password, "Original Name")
	fake := &fakeGoogle{user: googleUser{Sub: "linked-sub", Email: strings.ToUpper(email), EmailVerified: true, Name: "Google Name", HostedDomain: "example.com"}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	recorder, err := completeGoogle(t, f, "code", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	session := oauthSession(t, f, recorder)
	if session.User.Id != signup.Body.User.Id {
		t.Fatalf("linked user=%s want %s", session.User.Id, signup.Body.User.Id)
	}
	var sub, name, storedEmail string
	var noPassword bool
	err = f.pool.QueryRow(t.Context(), "SELECT google_sub, name, email, password_hash IS NULL FROM users WHERE email = $1", email).Scan(&sub, &name, &storedEmail, &noPassword)
	if err != nil {
		t.Fatal(err)
	}
	if sub != "linked-sub" || name != "Original Name" || storedEmail != email || !noPassword {
		t.Fatalf("google_sub=%q name=%q email=%q noPassword=%v", sub, name, storedEmail, noPassword)
	}
	if _, err = f.login(email, password, uniqueIP()); !isCode(err, "invalid_credentials") {
		t.Fatalf("password login after link err=%v", err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); err == nil {
		t.Fatal("session from before the link still resolves")
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+session.AccessToken); err != nil {
		t.Fatalf("google session err=%v", err)
	}
}

func TestGoogleSignInLinksGithubUser(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("both")
	github := &fakeGithub{
		user:   githubUser{ID: 7070, Login: "both", Name: "Both Providers", AvatarURL: "https://avatars.githubusercontent.com/u/7070"},
		emails: []githubEmail{{Email: email, Primary: true, Verified: true}},
	}
	f.enableGithub(github.start(t))
	githubStart := startGithub(t, f)
	githubRecorder, err := completeGithub(t, f, "code", githubStart.state, githubStart.cookie)
	if err != nil {
		t.Fatal(err)
	}
	githubUserID := oauthSession(t, f, githubRecorder).User.Id
	fake := &fakeGoogle{user: googleUser{Sub: "both-sub", Email: email, EmailVerified: true, Name: "Google Name", Picture: "https://lh3.googleusercontent.com/a/both", HostedDomain: "example.com"}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	recorder, err := completeGoogle(t, f, "code", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	if session := oauthSession(t, f, recorder); session.User.Id != githubUserID {
		t.Fatalf("linked user=%s want %s", session.User.Id, githubUserID)
	}
	var githubID int64
	var sub, avatar string
	err = f.pool.QueryRow(t.Context(), "SELECT github_id, google_sub, avatar_url FROM users WHERE email = $1", email).Scan(&githubID, &sub, &avatar)
	if err != nil {
		t.Fatal(err)
	}
	if githubID != 7070 || sub != "both-sub" || avatar != "https://avatars.githubusercontent.com/u/7070" {
		t.Fatalf("github_id=%d google_sub=%q avatar=%q", githubID, sub, avatar)
	}
	githubStart = startGithub(t, f)
	githubRecorder, err = completeGithub(t, f, "code", githubStart.state, githubStart.cookie)
	if err != nil {
		t.Fatal(err)
	}
	if session := oauthSession(t, f, githubRecorder); session.User.Id != githubUserID {
		t.Fatalf("github sign-in after link user=%s want %s", session.User.Id, githubUserID)
	}
}

func TestGoogleSignInFindsUserBySubAfterEmailChange(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("moved")
	fake := &fakeGoogle{user: googleUser{Sub: "moved-sub", Email: email, EmailVerified: true, Name: "First Name"}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	recorder, err := completeGoogle(t, f, "code", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	firstID := oauthSession(t, f, recorder).User.Id
	fake.setUser(googleUser{Sub: "moved-sub", Email: uniqueEmail("moved-new"), EmailVerified: true, Name: "Second Name"})
	start = startGoogle(t, f, fake)
	recorder, err = completeGoogle(t, f, "code", start.state, start.cookie)
	if err != nil {
		t.Fatal(err)
	}
	session := oauthSession(t, f, recorder)
	if session.User.Id != firstID || string(session.User.Email) != email || session.User.Name != "Second Name" {
		t.Fatalf("repeat sign-in user=%+v want id %s", session.User, firstID)
	}
	var users int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE google_sub = 'moved-sub'").Scan(&users); err != nil || users != 1 {
		t.Fatalf("users=%d err=%v", users, err)
	}
}
