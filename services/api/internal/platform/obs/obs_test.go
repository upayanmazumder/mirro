package obs

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTelemetry(t *testing.T) {
	var output bytes.Buffer
	telemetry, err := New(t.Context(), &output, slog.LevelInfo, "")
	if err != nil {
		t.Fatal(err)
	}
	telemetry.Logger.Debug("hidden")
	telemetry.Logger.Info("visible")
	if !strings.Contains(output.String(), `"msg":"visible"`) || strings.Contains(output.String(), "hidden") {
		t.Fatal(output.String())
	}
	response := httptest.NewRecorder()
	telemetry.Metrics.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if response.Code != 200 || !strings.Contains(response.Body.String(), "go_goroutines") {
		t.Fatal("metrics missing")
	}
	if err = telemetry.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
}
