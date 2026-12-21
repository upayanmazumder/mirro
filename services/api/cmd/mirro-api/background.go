package main

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/outbox"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
)

func startBackground(ctx context.Context, pool *pgxpool.Pool, cache *valkey.Client, logger *slog.Logger) {
	relay := outbox.NewRelay(pool, cache, logger)
	go func() {
		if err := relay.Run(ctx); err != nil && !errors.Is(err, context.Canceled) {
			logger.ErrorContext(ctx, "outbox relay stopped", slog.Any("error", err))
		}
	}()
	go runIdempotencyCleanup(ctx, pool, logger)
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
