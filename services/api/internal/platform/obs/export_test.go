package obs

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestTraceExport(t *testing.T) {
	var exported atomic.Int64
	collector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/traces" {
			t.Errorf("path=%s", r.URL.Path)
		}
		exported.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer collector.Close()
	telemetry, err := New(t.Context(), io.Discard, slog.LevelInfo, collector.URL)
	if err != nil {
		t.Fatal(err)
	}
	_, span := telemetry.provider.Tracer("test").Start(t.Context(), "test-span")
	span.End()
	if err = telemetry.Shutdown(t.Context()); err != nil {
		t.Fatal(err)
	}
	if exported.Load() != 1 {
		t.Fatal("trace not delivered")
	}
}
