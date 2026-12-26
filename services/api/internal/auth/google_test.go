package auth

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/oauth2"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

const (
	googleTestClientID = "google-client-id"
	googleTestKeyID    = "google-test-key"
)

type googleUser struct {
	Sub           string
	Email         string
	EmailVerified bool
	Name          string
	Picture       string
	HostedDomain  string
}

// fakeGoogle serves the discovery document, the signing keys, and a token endpoint that
// checks the PKCE verifier and returns a signed id_token.
type fakeGoogle struct {
	mu        sync.Mutex
	key       *rsa.PrivateKey
	issuer    string
	audience  string
	challenge string
	form      url.Values
	user      googleUser
}

func (g *fakeGoogle) start(t *testing.T) *httptest.Server {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	g.key = key
	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{
			"issuer":                                g.issuer,
			"authorization_endpoint":                g.issuer + "/o/oauth2/v2/auth",
			"token_endpoint":                        g.issuer + "/token",
			"jwks_uri":                              g.issuer + "/jwks",
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})
	mux.HandleFunc("GET /jwks", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, map[string]any{"keys": []map[string]string{{
			"kty": "RSA",
			"alg": "RS256",
			"use": "sig",
			"kid": googleTestKeyID,
			"n":   base64.RawURLEncoding.EncodeToString(key.N.Bytes()),
			"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes()),
		}}})
	})
	mux.HandleFunc("POST /token", g.token)
	// The issuer is set before the server starts, so handlers read it without a lock.
	server := httptest.NewUnstartedServer(mux)
	g.issuer = "http://" + server.Listener.Addr().String()
	server.Start()
	t.Cleanup(server.Close)
	return server
}

func (g *fakeGoogle) token(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	g.mu.Lock()
	g.form = r.PostForm
	challenge, user, audience := g.challenge, g.user, g.audience
	g.mu.Unlock()
	if challenge != "" && oauth2.S256ChallengeFromVerifier(r.PostForm.Get("code_verifier")) != challenge {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
		return
	}
	if audience == "" {
		audience = googleTestClientID
	}
	now := time.Now()
	idToken := jwt.NewWithClaims(jwt.SigningMethodRS256, jwt.MapClaims{
		"iss":            g.issuer,
		"aud":            audience,
		"sub":            user.Sub,
		"email":          user.Email,
		"email_verified": user.EmailVerified,
		"name":           user.Name,
		"picture":        user.Picture,
		"hd":             user.HostedDomain,
		"iat":            now.Unix(),
		"exp":            now.Add(time.Hour).Unix(),
	})
	idToken.Header["kid"] = googleTestKeyID
	signed, err := idToken.SignedString(g.key)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]any{"access_token": "ya29.test", "token_type": "Bearer", "expires_in": 3600, "id_token": signed})
}

func (g *fakeGoogle) formValues() url.Values {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.form
}

func (g *fakeGoogle) setUser(user googleUser) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.user = user
}

func (f *fixture) enableGoogle(server *httptest.Server) {
	f.service.cfg.PublicURL = testOrigin
	f.service.cfg.APIPublicURL = "https://api.mirro.example"
	f.service.google = newGoogleClient(googleTestClientID, "google-client-secret")
	f.service.google.setBaseURLs(server.URL)
}

type googleStart struct {
	location string
	cookie   *http.Cookie
	state    string
	verifier string
}

// startGoogle begins sign-in and tells the fake which PKCE challenge the browser carried.
func startGoogle(t *testing.T, f *fixture, fake *fakeGoogle) googleStart {
	t.Helper()
	response, err := f.handler.StartGoogleSignIn(t.Context(), apigen.StartGoogleSignInRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitStartGoogleSignInResponse(recorder); err != nil {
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
	fake.mu.Lock()
	fake.challenge = parsed.Query().Get("code_challenge")
	fake.mu.Unlock()
	return googleStart{location: location, cookie: cookie, state: state, verifier: verifier}
}

func completeGoogle(t *testing.T, f *fixture, code, state string, cookie *http.Cookie) (*httptest.ResponseRecorder, error) {
	t.Helper()
	r := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback", nil)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	response, err := f.handler.CompleteGoogleSignIn(WithRequest(t.Context(), r), apigen.CompleteGoogleSignInRequestObject{
		Params: apigen.CompleteGoogleSignInParams{Code: &code, State: state},
	})
	if err != nil {
		return nil, err
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitCompleteGoogleSignInResponse(recorder); err != nil {
		t.Fatal(err)
	}
	return recorder, nil
}

func TestGoogleStateMismatch(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGoogle{user: googleUser{Sub: "state", Email: uniqueEmail("state"), EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	if _, err := completeGoogle(t, f, "code", "wrong-state", start.cookie); !isCode(err, "oauth_state_mismatch") {
		t.Fatalf("wrong state err=%v", err)
	}
	if _, err := completeGoogle(t, f, "code", start.state, nil); !isCode(err, "oauth_state_mismatch") {
		t.Fatalf("missing cookie err=%v", err)
	}
	if fake.formValues() != nil {
		t.Fatal("token exchange ran for mismatched state")
	}
}

func TestGoogleRejectsWrongVerifier(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("pkce")
	fake := &fakeGoogle{user: googleUser{Sub: "pkce", Email: email, EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	forged := &http.Cookie{Name: oauthStateCookieName, Value: start.state + "." + oauth2.GenerateVerifier()}
	if _, err := completeGoogle(t, f, "code", start.state, forged); !isCode(err, "oauth_provider_unavailable") {
		t.Fatalf("wrong verifier err=%v", err)
	}
	var users int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE email = $1", email).Scan(&users); err != nil || users != 0 {
		t.Fatalf("users=%d err=%v", users, err)
	}
}

func TestGoogleSignInDisabled(t *testing.T) {
	f := newFixture(t)
	if _, err := f.handler.StartGoogleSignIn(t.Context(), apigen.StartGoogleSignInRequestObject{}); !isCode(err, "not_found") {
		t.Fatalf("start err=%v", err)
	}
	_, err := f.handler.CompleteGoogleSignIn(t.Context(), apigen.CompleteGoogleSignInRequestObject{
		Params: apigen.CompleteGoogleSignInParams{Code: new("code"), State: "state"},
	})
	if !isCode(err, "not_found") {
		t.Fatalf("callback err=%v", err)
	}
}

func TestGoogleSignInRejectsUnverifiedEmail(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGoogle{user: googleUser{Sub: "unverified", Email: uniqueEmail("unverified"), EmailVerified: false}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	if _, err := completeGoogle(t, f, "code", start.state, start.cookie); !isCode(err, "oauth_email_unverified") {
		t.Fatalf("unverified err=%v", err)
	}
}

func TestGoogleRejectsTokenForAnotherClient(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGoogle{audience: "another-client", user: googleUser{Sub: "audience", Email: uniqueEmail("audience"), EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	if _, err := completeGoogle(t, f, "code", start.state, start.cookie); !isCode(err, "oauth_provider_unavailable") {
		t.Fatalf("audience err=%v", err)
	}
}
