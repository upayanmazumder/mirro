package httpapi

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

func TestLogsExcludeCredentials(t *testing.T) {
	var logs bytes.Buffer
	ok := pingFunc(func(context.Context) error { return nil })
	handler, err := New(config.Config{}, Dependencies{Postgres: ok, Valkey: ok, Sync: ok}, slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/login?ticket=private-ticket", strings.NewReader(`{"email":"bad","password":"private-password"}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer private-token")
	handler.ServeHTTP(httptest.NewRecorder(), request)
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/health/live", nil))
	for _, secret := range []string{"private-ticket", "private-password", "private-token"} {
		if strings.Contains(logs.String(), secret) {
			t.Fatalf("log disclosed %s", secret)
		}
	}
	if !strings.Contains(logs.String(), `"operation":"GetLiveness"`) {
		t.Fatal(logs.String())
	}
}
