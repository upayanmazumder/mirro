package platform_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
	"github.com/upayanmazumder/mirro/services/api/migrations"
)

var suite *testkit.Suite

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	var err error
	suite, err = testkit.Start(ctx)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	code := m.Run()
	ctx, cancel = context.WithTimeout(context.Background(), 20*time.Second)
	if err = suite.Close(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		code = 1
	}
	cancel()
	os.Exit(code)
}

func TestMigrations(t *testing.T) {
	rawURL := suite.Database(t)
	pool, err := postgres.Open(t.Context(), rawURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var count int
	if err = pool.QueryRow(t.Context(), "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'").Scan(&count); err != nil || count != 20 {
		t.Fatalf("tables=%d err=%v", count, err)
	}
	var missing int
	err = pool.QueryRow(t.Context(), `SELECT count(*) FROM pg_constraint c WHERE c.contype='f' AND c.connamespace='public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid=c.conrelid AND i.indisvalid AND (i.indkey::smallint[])[0:cardinality(c.conkey)-1] @> c.conkey)`).Scan(&missing)
	if err != nil || missing != 0 {
		t.Fatalf("unindexed foreign keys=%d err=%v", missing, err)
	}
	if err = migrations.Run(t.Context(), rawURL, true); err != nil {
		t.Fatal(err)
	}
	if err = migrations.Run(t.Context(), rawURL, false); err != nil {
		t.Fatal(err)
	}
	if err = migrations.Run(t.Context(), rawURL, false); err != nil {
		t.Fatal(err)
	}
	if pool.Config().MaxConns != 10 || pool.Config().ConnConfig.RuntimeParams["statement_timeout"] != "5000" {
		t.Fatal("pool settings")
	}
}

func TestTransactionsAndEvents(t *testing.T) {
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := t.Context()
	attempts := 0
	err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		attempts++
		if _, e := tx.Exec(ctx, "INSERT INTO outbox(kind,target,payload) VALUES('publish','rollback','payload')"); e != nil {
			return e
		}
		if attempts < 3 {
			return &pgconn.PgError{Code: "40001"}
		}
		return events.Publish(ctx, tx, "board:test", map[string]string{"type": "board.deleted"})
	})
	if err != nil || attempts != 3 {
		t.Fatalf("attempts=%d err=%v", attempts, err)
	}
	var count int
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM outbox").Scan(&count); err != nil || count != 2 {
		t.Fatalf("rows=%d err=%v", count, err)
	}
	sentinel := errors.New("rollback")
	err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		if e := events.Publish(ctx, tx, "rollback", map[string]string{"type": "board.deleted"}); e != nil {
			return e
		}
		return sentinel
	})
	if !errors.Is(err, sentinel) {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, "SELECT count(*) FROM outbox").Scan(&count); err != nil || count != 2 {
		t.Fatalf("rows=%d err=%v", count, err)
	}
	err = postgres.InTx(ctx, pool, func(tx pgx.Tx) error { return events.Publish(ctx, tx, "invalid", make(chan int)) })
	if err == nil {
		t.Fatal("invalid payload committed")
	}
	attempts = 0
	err = postgres.InTx(ctx, pool, func(pgx.Tx) error { attempts++; return &pgconn.PgError{Code: "40P01"} })
	if err == nil || attempts != 4 {
		t.Fatalf("retry exhaustion attempts=%d err=%v", attempts, err)
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if err = postgres.InTx(canceled, pool, func(pgx.Tx) error { return nil }); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestValkeyAndLimits(t *testing.T) {
	client, err := valkey.Open(suite.ValkeyURL)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	ctx := t.Context()
	if err = client.Ping(ctx); err != nil {
		t.Fatal(err)
	}
	if err = client.Publish(ctx, "test-events", []byte(`{"type":"test"}`)); err != nil {
		t.Fatal(err)
	}
	stream := "test-stream-" + strings.ReplaceAll(t.Name(), "/", "-")
	if err = client.Enqueue(ctx, stream, "job-123"); err != nil {
		t.Fatal(err)
	}
	entries, err := client.Do(ctx, client.B().Xrange().Key(stream).Start("-").End("+").Build()).AsXRange()
	if err != nil || len(entries) != 1 || entries[0].FieldValues["job_id"] != "job-123" {
		t.Fatalf("entries=%v err=%v", entries, err)
	}
	limiter := ratelimit.New(client.Client)
	key := fmt.Sprint(time.Now().UnixNano())
	for i := range 3 {
		allowed, e := limiter.Allow(ctx, "login", key, 2, time.Minute)
		if e != nil || allowed != (i < 2) {
			t.Fatalf("attempt=%d allowed=%v err=%v", i, allowed, e)
		}
	}
	ttl, err := client.Do(ctx, client.B().Pttl().Key("mirro:rl:login:"+key).Build()).AsInt64()
	if err != nil || ttl <= 0 {
		t.Fatalf("ttl=%d err=%v", ttl, err)
	}
}
