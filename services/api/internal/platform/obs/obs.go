package obs

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.40.0"
)

type Metrics struct {
	httpRequests  *prometheus.CounterVec
	httpDuration  *prometheus.HistogramVec
	outboxPending prometheus.Gauge
}

func NewMetrics(registry prometheus.Registerer) *Metrics {
	metrics := &Metrics{
		httpRequests:  prometheus.NewCounterVec(prometheus.CounterOpts{Name: "mirro_api_http_requests_total", Help: "HTTP requests by route and status."}, []string{"route", "status"}),
		httpDuration:  prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "mirro_api_http_request_duration_seconds", Help: "HTTP request duration in seconds by route."}, []string{"route"}),
		outboxPending: prometheus.NewGauge(prometheus.GaugeOpts{Name: "mirro_outbox_pending", Help: "Outbox rows waiting to be published."}),
	}
	registry.MustRegister(metrics.httpRequests, metrics.httpDuration, metrics.outboxPending)
	return metrics
}

func (m *Metrics) ObserveHTTP(route string, status int, duration time.Duration) {
	if m == nil {
		return
	}
	m.httpRequests.WithLabelValues(route, strconv.Itoa(status)).Inc()
	m.httpDuration.WithLabelValues(route).Observe(duration.Seconds())
}

func (m *Metrics) SetOutboxPending(count int) {
	if m == nil {
		return
	}
	m.outboxPending.Set(float64(count))
}

type Telemetry struct {
	Logger     *slog.Logger
	Metrics    http.Handler
	AppMetrics *Metrics
	provider   *sdktrace.TracerProvider
}

func New(ctx context.Context, writer io.Writer, level slog.Level, endpoint string) (*Telemetry, error) {
	options := []sdktrace.TracerProviderOption{sdktrace.WithResource(resource.NewWithAttributes(semconv.SchemaURL, semconv.ServiceName("mirro-api")))}
	if endpoint != "" {
		exporter, err := otlptracehttp.New(ctx, otlptracehttp.WithEndpointURL(endpoint), otlptracehttp.WithURLPath("/v1/traces"))
		if err != nil {
			return nil, err
		}
		options = append(options, sdktrace.WithBatcher(exporter))
	}
	provider := sdktrace.NewTracerProvider(options...)
	otel.SetTracerProvider(provider)
	otel.SetTextMapPropagator(propagation.TraceContext{})
	registry := prometheus.NewRegistry()
	registry.MustRegister(collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
	return &Telemetry{Logger: slog.New(slog.NewJSONHandler(writer, &slog.HandlerOptions{Level: level})), Metrics: promhttp.HandlerFor(registry, promhttp.HandlerOpts{}), AppMetrics: NewMetrics(registry), provider: provider}, nil
}
func (t *Telemetry) Shutdown(ctx context.Context) error { return t.provider.Shutdown(ctx) }
