package auth

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type githubUser struct {
	ID        int64  `json:"id"`
	Login     string `json:"login"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

type githubEmail struct {
	Email    string `json:"email"`
	Primary  bool   `json:"primary"`
	Verified bool   `json:"verified"`
}

type fakeGithub struct {
	mu          sync.Mutex
	tokenStatus int
	form        url.Values
	user        githubUser
	emails      []githubEmail
}

func (g *fakeGithub) start(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /login/oauth/access_token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		g.mu.Lock()
		g.form = r.PostForm
		status := g.tokenStatus
		g.mu.Unlock()
		if status != 0 {
			w.WriteHeader(status)
			return
		}
		writeJSON(w, map[string]string{"access_token": "gho_test", "token_type": "bearer"})
	})
	mux.HandleFunc("GET /user", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer gho_test" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		g.mu.Lock()
		user := g.user
		g.mu.Unlock()
		writeJSON(w, user)
	})
	mux.HandleFunc("GET /user/emails", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer gho_test" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		g.mu.Lock()
		emails := g.emails
		g.mu.Unlock()
		writeJSON(w, emails)
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	return server
}

func writeJSON(w http.ResponseWriter, value any) {
	// The OAuth client reads a plain-text body as a form, so the type must say JSON.
	w.Header().Set("Content-Type", "application/json")
	data, err := json.Marshal(value)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if _, err = w.Write(data); err != nil {
		return
	}
}

func (g *fakeGithub) formValues() url.Values {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.form
}

func (f *fixture) enableGithub(server *httptest.Server) {
	f.service.cfg.PublicURL = testOrigin
	f.service.cfg.APIPublicURL = "https://api.mirro.example"
	f.service.github = newGithubClient("client-id", "client-secret")
	f.service.github.setBaseURLs(server.URL, server.URL)
}

type githubStart struct {
	location string
	cookie   *http.Cookie
	state    string
	verifier string
}

func startGithub(t *testing.T, f *fixture) githubStart {
	t.Helper()
	response, err := f.handler.StartGithubSignIn(t.Context(), apigen.StartGithubSignInRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitStartGithubSignInResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusFound {
		t.Fatalf("status %d", recorder.Code)
	}
	location := recorder.Header().Get("Location")
	parsed, err := url.Parse(location)
	if err != nil {
		t.Fatal(err)
	}
	state := parsed.Query().Get("state")
	cookie := findSetCookie(t, recorder.Header().Values("Set-Cookie"), oauthStateCookieName)
	cookieState, verifier, ok := parseOAuthStateCookie(cookie.Value)
	if !ok || cookieState != state {
		t.Fatalf("state cookie %q does not match state %q", cookie.Value, state)
	}
	return githubStart{location: location, cookie: cookie, state: state, verifier: verifier}
}

func completeGithub(t *testing.T, f *fixture, code, state string, cookie *http.Cookie) (*httptest.ResponseRecorder, error) {
	t.Helper()
	r := httptest.NewRequest(http.MethodGet, "/api/auth/github/callback", nil)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	response, err := f.handler.CompleteGithubSignIn(WithRequest(t.Context(), r), apigen.CompleteGithubSignInRequestObject{
		Params: apigen.CompleteGithubSignInParams{Code: code, State: state},
	})
	if err != nil {
		return nil, err
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitCompleteGithubSignInResponse(recorder); err != nil {
		t.Fatal(err)
	}
	return recorder, nil
}

func findSetCookie(t *testing.T, headers []string, name string) *http.Cookie {
	t.Helper()
	for _, header := range headers {
		cookie, err := http.ParseSetCookie(header)
		if err != nil {
			t.Fatal(err)
		}
		if cookie.Name == name {
			return cookie
		}
	}
	t.Fatalf("missing cookie %s", name)
	return nil
}

func TestGithubStateMismatch(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGithub{
		user:   githubUser{ID: 1, Login: "state"},
		emails: []githubEmail{{Email: uniqueEmail("state"), Primary: true, Verified: true}},
	}
	f.enableGithub(fake.start(t))
	start := startGithub(t, f)
	if _, err := completeGithub(t, f, "code", "wrong-state", start.cookie); !isCode(err, "oauth_state_mismatch") {
		t.Fatalf("wrong state err=%v", err)
	}
	if _, err := completeGithub(t, f, "code", start.state, nil); !isCode(err, "oauth_state_mismatch") {
		t.Fatalf("missing cookie err=%v", err)
	}
	if fake.formValues() != nil {
		t.Fatal("token exchange ran for mismatched state")
	}
}

func TestGithubSignInDisabled(t *testing.T) {
	f := newFixture(t)
	if _, err := f.handler.StartGithubSignIn(t.Context(), apigen.StartGithubSignInRequestObject{}); !isCode(err, "not_found") {
		t.Fatalf("start err=%v", err)
	}
	_, err := f.handler.CompleteGithubSignIn(t.Context(), apigen.CompleteGithubSignInRequestObject{
		Params: apigen.CompleteGithubSignInParams{Code: "code", State: "state"},
	})
	if !isCode(err, "not_found") {
		t.Fatalf("callback err=%v", err)
	}
}

func TestGithubSignInRejectsUnverifiedEmail(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGithub{
		user:   githubUser{ID: 2, Login: "unverified"},
		emails: []githubEmail{{Email: uniqueEmail("unverified"), Primary: true, Verified: false}},
	}
	f.enableGithub(fake.start(t))
	start := startGithub(t, f)
	if _, err := completeGithub(t, f, "code", start.state, start.cookie); !isCode(err, "oauth_email_unverified") {
		t.Fatalf("unverified err=%v", err)
	}
}

func TestGithubProviderUnavailable(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGithub{tokenStatus: http.StatusBadGateway}
	f.enableGithub(fake.start(t))
	start := startGithub(t, f)
	if _, err := completeGithub(t, f, "code", start.state, start.cookie); !isCode(err, "oauth_provider_unavailable") {
		t.Fatalf("provider err=%v", err)
	}
}
