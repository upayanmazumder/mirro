package platform_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	vk "github.com/valkey-io/valkey-go"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/outbox"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
)

type failingPublisher struct{}

func (failingPublisher) Publish(context.Context, string, []byte) error { return errors.New("down") }
func (failingPublisher) Enqueue(context.Context, string, string) error { return errors.New("down") }

func TestOutboxRelay(t *testing.T) {
	ctx := t.Context()
	pool, err := postgres.Open(ctx, suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	client, err := valkey.Open(suite.ValkeyURL)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	logger := slog.New(slog.DiscardHandler)
	telemetry, err := obs.New(ctx, io.Discard, slog.LevelInfo, "")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = telemetry.Shutdown(context.WithoutCancel(ctx)) }()
	relay := outbox.NewRelay(pool, client, logger, telemetry.AppMetrics)
	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	go func() { _ = relay.Run(runCtx) }()

	channel := "mirro:test:" + uuid.NewString()
	messages := make(chan string, 32)
	subCtx, subCancel := context.WithCancel(runCtx)
	defer subCancel()
	go func() {
		_ = client.Receive(subCtx, client.B().Subscribe().Channel(channel).Build(), func(msg vk.PubSubMessage) {
			messages <- msg.Message
		})
	}()
	warmup := "warmup-" + uuid.NewString()
	ready := false
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); {
		if err = client.Publish(ctx, channel, []byte(warmup)); err != nil {
			t.Fatal(err)
		}
		select {
		case msg := <-messages:
			if msg == warmup {
				ready = true
			}
		case <-time.After(20 * time.Millisecond):
		}
		if ready {
			break
		}
	}
	if !ready {
		t.Fatal("subscriber not ready")
	}
	if err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		return events.Publish(ctx, tx, channel, map[string]string{"type": "test.event"})
	}); err != nil {
		t.Fatal(err)
	}
	select {
	case msg := <-messages:
		var event map[string]string
		if err = json.Unmarshal([]byte(msg), &event); err != nil || event["type"] != "test.event" {
			t.Fatalf("message=%q err=%v", msg, err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("publish event not delivered")
	}
	stream := "mirro:test-stream:" + uuid.NewString()
	jobID := uuid.NewString()
	if err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		return events.Enqueue(ctx, tx, stream, jobID)
	}); err != nil {
		t.Fatal(err)
	}
	var delivered bool
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); {
		entries, queryErr := client.Do(ctx, client.B().Xrange().Key(stream).Start("-").End("+").Build()).AsXRange()
		if queryErr == nil && len(entries) == 1 && entries[0].FieldValues["job_id"] == jobID {
			delivered = true
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !delivered {
		t.Fatal("stream event not delivered")
	}
	sentinel := errors.New("rollback")
	rolledBackChannel := "mirro:rollback:" + uuid.NewString()
	err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		if publishErr := events.Publish(ctx, tx, rolledBackChannel, map[string]string{"type": "never"}); publishErr != nil {
			return publishErr
		}
		return sentinel
	})
	if !errors.Is(err, sentinel) {
		t.Fatal(err)
	}
	var rolledBack int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE target = $1", rolledBackChannel).Scan(&rolledBack); err != nil || rolledBack != 0 {
		t.Fatalf("rolled back rows=%d err=%v", rolledBack, err)
	}

	failing := outbox.NewRelay(pool, failingPublisher{}, logger, telemetry.AppMetrics)
	failingTarget := "mirro:fail:" + uuid.NewString()
	var failingID int64
	if err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, "INSERT INTO outbox (kind,target,payload) VALUES ('publish',$1,'{}') RETURNING id", failingTarget).Scan(&failingID)
	}); err != nil {
		t.Fatal(err)
	}
	if err = failing.Drain(ctx); err != nil {
		t.Fatal(err)
	}
	var attempts int32
	var lastError *string
	if err = pool.QueryRow(ctx, "SELECT attempts, last_error FROM outbox WHERE id = $1", failingID).Scan(&attempts, &lastError); err != nil || attempts != 1 || lastError == nil {
		t.Fatalf("attempts=%d last_error=%v err=%v", attempts, lastError, err)
	}
	if err = failing.Drain(ctx); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "SELECT attempts FROM outbox WHERE id = $1", failingID).Scan(&attempts); err != nil || attempts != 1 {
		t.Fatalf("backoff attempts=%d err=%v", attempts, err)
	}
	time.Sleep(150 * time.Millisecond)
	if err = failing.Drain(ctx); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "SELECT attempts FROM outbox WHERE id = $1", failingID).Scan(&attempts); err != nil || attempts != 2 {
		t.Fatalf("retry attempts=%d err=%v", attempts, err)
	}
	metricsResponse := httptest.NewRecorder()
	telemetry.Metrics.ServeHTTP(metricsResponse, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if metricsResponse.Code != http.StatusOK || !strings.Contains(metricsResponse.Body.String(), "mirro_outbox_pending") {
		t.Fatalf("outbox metrics missing: %s", metricsResponse.Body.String())
	}
}
