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

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

type pingFunc func(context.Context) error

func (f pingFunc) Ping(ctx context.Context) error { return f(ctx) }
func testHandler(t *testing.T, down int) http.Handler {
	t.Helper()
	ok := pingFunc(func(context.Context) error { return nil })
	checks := []Pinger{ok, ok, ok}
	if down >= 0 {
		checks[down] = pingFunc(func(context.Context) error { return errors.New("private dependency failure") })
	}
	handler, err := New(config.Config{APIPublicURL: "https://api.mirro.example", SyncPublicURL: "ws://localhost:8090", AllowedOrigins: []string{"https://mirro.example"}}, Dependencies{Postgres: checks[0], Valkey: checks[1], Sync: checks[2]}, slog.New(slog.DiscardHandler))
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
		{"POST", "/api/auth/login", `{"email":"not-email"}`, 422, "validation_error"}, {"GET", "/api/missing", "", 404, "not_found"}, {"GET", "/api/me", "", 501, "internal_error"}, {"GET", "/api/config", "", 200, ""},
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
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.APIURL != "https://api.mirro.example" || body.SyncURL != "ws://localhost:8090" || body.GithubEnabled {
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
