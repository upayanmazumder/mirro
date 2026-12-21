package main

import (
	"context"
	"fmt"
	"log/slog"
)

type seeder func(context.Context) error

func seed(ctx context.Context, logger *slog.Logger, seeders []seeder) error {
	for i, run := range seeders {
		if err := run(ctx); err != nil {
			return fmt.Errorf("seeder %d: %w", i, err)
		}
	}
	logger.InfoContext(ctx, "seed completed", slog.Int("seeders", len(seeders)))
	return nil
}
