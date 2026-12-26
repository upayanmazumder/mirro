package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

type pingFunc func(context.Context) error

func (f pingFunc) Ping(ctx context.Context) error { return f(ctx) }

type stubAuth struct {
	resolve func(context.Context, string) (auth.Identity, error)
	me      func(context.Context) (apigen.User, error)
}

func (stubAuth) Signup(context.Context, apigen.SignupRequestObject) (apigen.SignupResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) Login(context.Context, apigen.LoginRequestObject) (apigen.LoginResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) Refresh(context.Context, apigen.RefreshRequestObject) (apigen.RefreshResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) UpdateMe(context.Context, apigen.UpdateMeRequestObject) (apigen.UpdateMeResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) GetMyPreferences(context.Context, apigen.GetMyPreferencesRequestObject) (apigen.GetMyPreferencesResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) PutMyPreferences(context.Context, apigen.PutMyPreferencesRequestObject) (apigen.PutMyPreferencesResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) Logout(context.Context, apigen.LogoutRequestObject) (apigen.LogoutResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) StartGithubSignIn(context.Context, apigen.StartGithubSignInRequestObject) (apigen.StartGithubSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) CompleteGithubSignIn(context.Context, apigen.CompleteGithubSignInRequestObject) (apigen.CompleteGithubSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) StartGoogleSignIn(context.Context, apigen.StartGoogleSignInRequestObject) (apigen.StartGoogleSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (stubAuth) CompleteGoogleSignIn(context.Context, apigen.CompleteGoogleSignInRequestObject) (apigen.CompleteGoogleSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (s stubAuth) Resolve(ctx context.Context, header string) (auth.Identity, error) {
	if s.resolve != nil {
		return s.resolve(ctx, header)
	}
	return auth.Identity{}, apperr.Unauthenticated()
}

func (s stubAuth) GetMe(ctx context.Context, _ apigen.GetMeRequestObject) (apigen.GetMeResponseObject, error) {
	if s.me != nil {
		user, err := s.me(ctx)
		if err != nil {
			return nil, err
		}
		return apigen.GetMe200JSONResponse(user), nil
	}
	return nil, pendingFeature{}
}

func testHandler(t *testing.T, down int) http.Handler {
	t.Helper()
	ok := pingFunc(func(context.Context) error { return nil })
	checks := []Pinger{ok, ok, ok}
	if down >= 0 {
		checks[down] = pingFunc(func(context.Context) error { return errors.New("private dependency failure") })
	}
	handler, err := New(config.Config{APIPublicURL: "https://api.mirro.example", SyncPublicURL: "ws://localhost:8090", AllowedOrigins: []string{"https://mirro.example"}}, Dependencies{Postgres: checks[0], Valkey: checks[1], Sync: checks[2], Auth: stubAuth{}}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func TestReadiness(t *testing.T) {
	for _, down := range []int{-1, 0, 1, 2} {
		t.Run(fmt.Sprint(down), func(t *testing.T) {
			handler := testHandler(t, down)
			for _, path := range []string{"/api/health/ready", "/api/health/live"} {
				response := httptest.NewRecorder()
				handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
				want := 200
				if down >= 0 && strings.HasSuffix(path, "ready") {
					want = 503
				}
				if response.Code != want {
					t.Fatalf("%s status %d: %s", path, response.Code, response.Body)
				}
				if strings.Contains(response.Body.String(), "private") {
					t.Fatal("private failure leaked")
				}
				if strings.HasSuffix(path, "ready") {
					var body struct {
						Status       string
						Dependencies map[string]string
					}
					if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
						t.Fatal(err)
					}
					for i, name := range []string{"postgres", "valkey", "sync"} {
						expected := "ok"
						if i == down {
							expected = "unavailable"
						}
						if body.Dependencies[name] != expected {
							t.Fatalf("%s: %v", name, body)
						}
					}
				}
			}
		})
	}
}

func TestBodyLimit(t *testing.T) {
	handler := testHandler(t, -1)
	for _, chunked := range []bool{false, true} {
		t.Run(fmt.Sprint(chunked), func(t *testing.T) {
			body := `{"email":"test@example.com","password":"` + strings.Repeat("x", 1<<20) + `"}`
			request := httptest.NewRequest(http.MethodPost, "/api/auth/login", strings.NewReader(body))
			if chunked {
				request.ContentLength = -1
			}
			request.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != http.StatusRequestEntityTooLarge {
				t.Fatalf("status %d: %s", response.Code, response.Body)
			}
		})
	}
}

func TestValidationAndFallback(t *testing.T) {
	handler := testHandler(t, -1)
	for _, tc := range []struct {
		method, path, body string
		status             int
		code               string
	}{
		{"POST", "/api/auth/login", `{"email":"not-email"}`, 422, "validation_error"}, {"GET", "/api/missing", "", 404, "not_found"}, {"GET", "/api/me", "", 401, "unauthenticated"}, {"GET", "/api/config", "", 200, ""},
	} {
		t.Run(tc.path, func(t *testing.T) {
			request := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
			if tc.body != "" {
				request.Header.Set("Content-Type", "application/json")
			}
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != tc.status {
				t.Fatalf("status %d: %s", response.Code, response.Body)
			}
			if tc.code != "" && !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) {
				t.Fatal(response.Body)
			}
			if response.Header().Get("X-Request-ID") == "" {
				t.Fatal("missing request id")
			}
		})
	}
}

func TestConfig(t *testing.T) {
	handler := testHandler(t, -1)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/config", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("status %d: %s", response.Code, response.Body)
	}
	var body struct {
		APIURL        string `json:"api_url"`
		SyncURL       string `json:"sync_url"`
		GithubEnabled bool   `json:"github_enabled"`
		GoogleEnabled bool   `json:"google_enabled"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.APIURL != "https://api.mirro.example" || body.SyncURL != "ws://localhost:8090" || body.GithubEnabled || body.GoogleEnabled {
		t.Fatalf("config: %+v", body)
	}
}

func TestCORS(t *testing.T) {
	handler := testHandler(t, -1)
	for _, tc := range []struct {
		origin string
		status int
	}{{"https://mirro.example", 204}, {"https://hostile.example", 403}} {
		request := httptest.NewRequest(http.MethodOptions, "/api/health/live", nil)
		request.Header.Set("Origin", tc.origin)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != tc.status {
			t.Fatal(response.Code)
		}
		if tc.status == 204 && response.Header().Get("Access-Control-Allow-Credentials") != "true" {
			t.Fatal("missing credential grant")
		}
		if tc.status == 403 && response.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal("cross-origin grant")
		}
	}
}

func TestAuthenticationMiddleware(t *testing.T) {
	userID := uuid.New()
	me := func(ctx context.Context) (apigen.User, error) {
		identity, ok := auth.IdentityFrom(ctx)
		if !ok || identity.UserID != userID {
			return apigen.User{}, errors.New("identity missing")
		}
		return apigen.User{Id: userID, Email: "owner@example.com", Name: "Owner"}, nil
	}
	resolve := func(_ context.Context, header string) (auth.Identity, error) {
		switch header {
		case "Bearer good":
			return auth.Identity{UserID: userID}, nil
		case "Bearer expired":
			return auth.Identity{}, apperr.TokenExpired()
		default:
			return auth.Identity{}, apperr.Unauthenticated()
		}
	}
	handler, err := New(config.Config{AllowedOrigins: []string{"https://mirro.example"}}, Dependencies{Auth: stubAuth{resolve: resolve, me: me}}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, header string
		status       int
		code         string
	}{
		{"missing", "", 401, "unauthenticated"},
		{"invalid", "Bearer bad", 401, "unauthenticated"},
		{"expired", "Bearer expired", 401, "token_expired"},
		{"valid", "Bearer good", 200, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, "/api/me", nil)
			if tc.header != "" {
				request.Header.Set("Authorization", tc.header)
			}
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != tc.status {
				t.Fatalf("status %d: %s", response.Code, response.Body)
			}
			if tc.code != "" && !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) {
				t.Fatal(response.Body)
			}
			if tc.code == "" && !strings.Contains(response.Body.String(), "owner@example.com") {
				t.Fatal(response.Body)
			}
		})
	}
}

func TestRecovery(t *testing.T) {
	logger := slog.New(slog.DiscardHandler)
	handler := identify(recoverPanic(logger, http.HandlerFunc(func(http.ResponseWriter, *http.Request) { panic("private panic") })))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
	if response.Code != 500 || strings.Contains(response.Body.String(), "private") {
		t.Fatal(response.Body)
	}
}

func TestErrorMapping(t *testing.T) {
	logger := slog.New(slog.DiscardHandler)
	for _, err := range []error{errors.New("private error"), fmt.Errorf("wrapped: %w", apperr.Forbidden()), &apperr.Error{Code: "unknown", Cause: errors.New("private error")}} {
		response := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodGet, "/", nil)
		identify(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { writeError(logger, w, r, err) })).ServeHTTP(response, request)
		if strings.Contains(response.Body.String(), "private") {
			t.Fatal(response.Body)
		}
		var payload struct {
			Error struct {
				Code, Message, RequestID string `json:",omitempty"`
			}
		}
		if e := json.Unmarshal(response.Body.Bytes(), &payload); e != nil {
			t.Fatal(e)
		}
		if payload.Error.Message != apperr.Messages[payload.Error.Code] {
			t.Fatal(response.Body)
		}
	}
}
