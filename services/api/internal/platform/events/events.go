package events

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// BoardChannel names the realtime channel for one board's events.
func BoardChannel(boardID uuid.UUID) string {
	return "mirro:board:" + boardID.String() + ":events"
}

// Publish records an event in the caller's transaction. Only the outbox relay contacts Valkey.
func Publish(ctx context.Context, tx pgx.Tx, target string, event any) error {
	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("encode event: %w", err)
	}
	return enqueue(ctx, tx, "publish", target, payload)
}

// Enqueue records a stream entry in the caller's transaction.
func Enqueue(ctx context.Context, tx pgx.Tx, stream, jobID string) error {
	return enqueue(ctx, tx, "xadd", stream, []byte(jobID))
}

func enqueue(ctx context.Context, tx pgx.Tx, kind, target string, payload []byte) error {
	if _, err := tx.Exec(ctx, "INSERT INTO outbox (kind,target,payload) VALUES ($1,$2,$3)", kind, target, payload); err != nil {
		return fmt.Errorf("enqueue event: %w", err)
	}
	_, err := tx.Exec(ctx, "SELECT pg_notify('mirro_outbox','')")
	return err
}
