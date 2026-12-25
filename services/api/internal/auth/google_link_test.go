package auth

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func gmailAddress(label string) string {
	return label + "-" + uuid.NewString() + "@gmail.com"
}

func signInWithGoogle(t *testing.T, f *fixture, fake *fakeGoogle) (*httptest.ResponseRecorder, error) {
	t.Helper()
	start := startGoogle(t, f, fake)
	return completeGoogle(t, f, "code", start.state, start.cookie)
}

func TestGoogleSignInKeepsLinkedSubject(t *testing.T) {
	f := newFixture(t)
	email := gmailAddress("owner")
	fake := &fakeGoogle{user: googleUser{Sub: "owner-sub", Email: email, EmailVerified: true, Name: "Owner"}}
	f.enableGoogle(fake.start(t))
	recorder, err := signInWithGoogle(t, f, fake)
	if err != nil {
		t.Fatal(err)
	}
	owner := oauthSession(t, f, recorder)
	fake.setUser(googleUser{Sub: "intruder-sub", Email: email, EmailVerified: true, Name: "Intruder"})
	if _, err = signInWithGoogle(t, f, fake); !isCode(err, "email_taken") {
		t.Fatalf("second subject err=%v", err)
	}
	var sub string
	if err = f.pool.QueryRow(t.Context(), "SELECT google_sub FROM users WHERE email = $1", email).Scan(&sub); err != nil || sub != "owner-sub" {
		t.Fatalf("google_sub=%q err=%v", sub, err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+owner.AccessToken); err != nil {
		t.Fatalf("owner session err=%v", err)
	}
}

func TestGoogleSignInRefusesNonAuthoritativeEmail(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("stale")
	password := "supersecret-password"
	signup := f.signup(email, password, "Password Owner")
	fake := &fakeGoogle{user: googleUser{Sub: "stale-sub", Email: email, EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	if _, err := signInWithGoogle(t, f, fake); !isCode(err, "oauth_email_unverified") {
		t.Fatalf("non-authoritative err=%v", err)
	}
	var linked, hasPassword bool
	err := f.pool.QueryRow(t.Context(), "SELECT google_sub IS NOT NULL, password_hash IS NOT NULL FROM users WHERE email = $1", email).Scan(&linked, &hasPassword)
	if err != nil || linked || !hasPassword {
		t.Fatalf("linked=%v hasPassword=%v err=%v", linked, hasPassword, err)
	}
	if _, err = f.service.Resolve(t.Context(), "Bearer "+signup.Body.AccessToken); err != nil {
		t.Fatalf("password session err=%v", err)
	}
}

func TestGoogleSignInLinksGmailWithoutHostedDomain(t *testing.T) {
	f := newFixture(t)
	email := gmailAddress("gmail")
	signup := f.signup(email, "supersecret-password", "Gmail Owner")
	fake := &fakeGoogle{user: googleUser{Sub: "gmail-sub", Email: strings.ToUpper(email), EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	recorder, err := signInWithGoogle(t, f, fake)
	if err != nil {
		t.Fatal(err)
	}
	if session := oauthSession(t, f, recorder); session.User.Id != signup.Body.User.Id {
		t.Fatalf("linked user=%s want %s", session.User.Id, signup.Body.User.Id)
	}
}

func TestSignupReplayAfterGoogleLink(t *testing.T) {
	f := newFixture(t)
	email := uniqueEmail("replay-link")
	key := uuid.New()
	request := apigen.SignupRequestObject{
		Params: apigen.SignupParams{IdempotencyKey: &key},
		Body:   &apigen.SignupInput{Email: types.Email(email), Password: "supersecret-password", Name: "Signup Caller"},
	}
	ctx := functionContext(t)
	if _, err := f.handler.Signup(ctx(), request); err != nil {
		t.Fatal(err)
	}
	fake := &fakeGoogle{user: googleUser{Sub: "replay-sub", Email: email, EmailVerified: true, HostedDomain: "example.com"}}
	f.enableGoogle(fake.start(t))
	if _, err := signInWithGoogle(t, f, fake); err != nil {
		t.Fatal(err)
	}
	if _, err := f.handler.Signup(ctx(), request); !isCode(err, "email_taken") {
		t.Fatalf("replay after link err=%v", err)
	}
}

func TestGoogleConsentDenied(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGoogle{user: googleUser{Sub: "denied", Email: gmailAddress("denied"), EmailVerified: true}}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	deny := func(state string) (apigen.CompleteGoogleSignInResponseObject, error) {
		r := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback", nil)
		r.AddCookie(start.cookie)
		return f.handler.CompleteGoogleSignIn(WithRequest(t.Context(), r), apigen.CompleteGoogleSignInRequestObject{
			Params: apigen.CompleteGoogleSignInParams{Error: new("access_denied"), State: state},
		})
	}
	if _, err := deny("wrong-state"); !isCode(err, "oauth_state_mismatch") {
		t.Fatalf("wrong state err=%v", err)
	}
	response, err := deny(start.state)
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitCompleteGoogleSignInResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusFound || recorder.Header().Get("Location") != testOrigin+"/login" {
		t.Fatalf("status=%d location=%s", recorder.Code, recorder.Header().Get("Location"))
	}
	cleared := findSetCookie(t, recorder.Header().Values("Set-Cookie"), oauthStateCookieName)
	if cleared.MaxAge >= 0 || cleared.Path != googleStateCookiePath {
		t.Fatalf("state cookie not cleared: %+v", cleared)
	}
	if fake.formValues() != nil {
		t.Fatal("token exchange ran for a denied consent")
	}
}

func TestGoogleCallbackRequiresCode(t *testing.T) {
	f := newFixture(t)
	fake := &fakeGoogle{}
	f.enableGoogle(fake.start(t))
	start := startGoogle(t, f, fake)
	r := httptest.NewRequest(http.MethodGet, "/api/auth/google/callback", nil)
	r.AddCookie(start.cookie)
	_, err := f.handler.CompleteGoogleSignIn(WithRequest(t.Context(), r), apigen.CompleteGoogleSignInRequestObject{
		Params: apigen.CompleteGoogleSignInParams{State: start.state},
	})
	if !isCode(err, "validation_error") {
		t.Fatalf("missing code err=%v", err)
	}
}
