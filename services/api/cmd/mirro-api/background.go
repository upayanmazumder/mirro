package main

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/eval"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/outbox"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
	"github.com/upayanmazumder/mirro/services/api/internal/push"
)

func startBackground(ctx context.Context, pool *pgxpool.Pool, cache *valkey.Client, logger *slog.Logger, metrics *obs.Metrics, sender *push.Sender) {
	relay := outbox.NewRelay(pool, cache, logger, metrics)
	if sender != nil {
		relay = relay.WithPusher(sender)
	}
	go func() {
		if err := relay.Run(ctx); err != nil && !errors.Is(err, context.Canceled) {
			logger.ErrorContext(ctx, "outbox relay stopped", slog.Any("error", err))
		}
	}()
	go runIdempotencyCleanup(ctx, pool, logger)
	go runEvalCleanup(ctx, pool, logger)
}

func runEvalCleanup(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		if err := eval.Cleanup(ctx, pool); err != nil && !errors.Is(err, context.Canceled) {
			logger.ErrorContext(ctx, "eval cleanup failed", slog.Any("error", err))
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func runIdempotencyCleanup(ctx context.Context, store idempotency.Queryer, logger *slog.Logger) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		if _, err := idempotency.Cleanup(ctx, store); err != nil && !errors.Is(err, context.Canceled) {
			logger.ErrorContext(ctx, "idempotency cleanup failed", slog.Any("error", err))
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
