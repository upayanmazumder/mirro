package httpapi

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func TestFieldErrors(t *testing.T) {
	handler := testHandler(t, -1)
	for _, body := range []string{`{"email":"bad","password":"1234567890"}`, `{"email":"user@example.com","password":"short"}`, `{"email":"user@example.com","password":"` + strings.Repeat("x", 129) + `"}`, `{}`} {
		request := httptest.NewRequest(http.MethodPost, "/api/auth/signup", strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != 422 {
			t.Fatalf("status=%d body=%s", response.Code, response.Body)
		}
		var payload struct {
			Error struct {
				Details []struct{ Code, Field, Message string }
			}
		}
		if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
			t.Fatal(err)
		}
		if len(payload.Error.Details) == 0 {
			t.Fatal("missing field errors")
		}
		for _, field := range payload.Error.Details {
			if _, ok := apperr.FieldMessages[field.Code]; !ok || field.Message == "" {
				t.Fatalf("field=%+v", field)
			}
		}
	}
}

func TestInvalidQuery(t *testing.T) {
	handler := testHandler(t, -1)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/workspaces?limit=1000", nil))
	if response.Code != 422 {
		t.Fatalf("%d %s", response.Code, response.Body)
	}
}

func TestInternalUnknownRoute(t *testing.T) {
	response := httptest.NewRecorder()
	handler, err := Internal(slog.New(slog.DiscardHandler), "internal-test-token", InternalDependencies{})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, "/internal/missing", nil)
	request.Header.Set("X-Mirro-Internal-Token", "internal-test-token")
	handler.ServeHTTP(response, request)
	if response.Code != 404 || !strings.Contains(response.Body.String(), `"code":"not_found"`) {
		t.Fatal(response.Body)
	}
}

func TestReadinessCancellation(t *testing.T) {
	check := pingFunc(func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() })
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	server := &Server{dependencies: Dependencies{Postgres: check, Valkey: check, Sync: check}}
	response, err := server.GetReadiness(ctx, apigen.GetReadinessRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	if err = response.VisitGetReadinessResponse(recorder); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != 503 {
		t.Fatal(recorder.Code)
	}
}
