package httpapi

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
)

func TestHTTPMetrics(t *testing.T) {
	telemetry, err := obs.New(t.Context(), io.Discard, slog.LevelInfo, "")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = telemetry.Shutdown(t.Context()) }()
	handler, err := New(config.Config{AllowedOrigins: []string{"https://mirro.example"}}, Dependencies{Auth: stubAuth{}, Metrics: telemetry.AppMetrics}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/config", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("config status %d: %s", response.Code, response.Body)
	}
	metricsResponse := httptest.NewRecorder()
	telemetry.Metrics.ServeHTTP(metricsResponse, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	body := metricsResponse.Body.String()
	for _, name := range []string{"mirro_api_http_requests_total", "mirro_api_http_request_duration_seconds"} {
		if !strings.Contains(body, name) {
			t.Fatalf("metric %s missing: %s", name, body)
		}
	}
	if !strings.Contains(body, `route="GetConfig"`) || strings.Contains(body, `route="/api/config"`) {
		t.Fatalf("unexpected route label: %s", body)
	}
}
