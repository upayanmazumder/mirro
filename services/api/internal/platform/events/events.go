package events

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Publish records an event in the caller's transaction. Only the outbox relay contacts Valkey.
func Publish(ctx context.Context, tx pgx.Tx, target string, event any) error {
	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("encode event: %w", err)
	}
	if _, err = tx.Exec(ctx, "INSERT INTO outbox (kind,target,payload) VALUES ('publish',$1,$2)", target, payload); err != nil {
		return fmt.Errorf("enqueue event: %w", err)
	}
	_, err = tx.Exec(ctx, "SELECT pg_notify('mirro_outbox','')")
	return err
}
