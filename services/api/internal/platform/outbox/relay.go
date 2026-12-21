package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
)

type Publisher interface {
	Publish(ctx context.Context, channel string, payload []byte) error
	Enqueue(ctx context.Context, stream, jobID string) error
}

type Relay struct {
	pool      *pgxpool.Pool
	publisher Publisher
	logger    *slog.Logger
	interval  time.Duration
	mu        sync.Mutex
	retryAt   map[int64]time.Time
	metrics   *obs.Metrics
}

func NewRelay(pool *pgxpool.Pool, publisher Publisher, logger *slog.Logger, metrics *obs.Metrics) *Relay {
	return &Relay{pool: pool, publisher: publisher, logger: logger, interval: time.Second, retryAt: map[int64]time.Time{}, metrics: metrics}
}

func (r *Relay) Run(ctx context.Context) error {
	notifications := make(chan struct{}, 1)
	go r.listen(ctx, notifications)
	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-notifications:
		case <-ticker.C:
		}
		if err := r.Drain(ctx); err != nil && !errors.Is(err, context.Canceled) {
			r.logger.ErrorContext(ctx, "outbox drain failed", slog.Any("error", err))
		}
	}
}

func (r *Relay) listen(ctx context.Context, signal chan<- struct{}) {
	conn, err := r.pool.Acquire(ctx)
	if err != nil {
		r.logger.ErrorContext(ctx, "outbox listener acquire failed", slog.Any("error", err))
		return
	}
	defer conn.Release()
	if _, err = conn.Exec(ctx, "LISTEN mirro_outbox"); err != nil {
		r.logger.ErrorContext(ctx, "outbox listen failed", slog.Any("error", err))
		return
	}
	for {
		if _, err = conn.Conn().WaitForNotification(ctx); err != nil {
			if !errors.Is(err, context.Canceled) {
				r.logger.ErrorContext(ctx, "outbox notification wait failed", slog.Any("error", err))
			}
			return
		}
		select {
		case signal <- struct{}{}:
		default:
		}
	}
}

type row struct {
	id       int64
	kind     string
	target   string
	payload  []byte
	attempts int32
}

func (r *Relay) Drain(ctx context.Context) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	rows, err := tx.Query(ctx, "SELECT id, kind, target, payload, attempts FROM outbox WHERE published_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED")
	if err != nil {
		return err
	}
	var batch []row
	for rows.Next() {
		var item row
		if err = rows.Scan(&item.id, &item.kind, &item.target, &item.payload, &item.attempts); err != nil {
			rows.Close()
			return err
		}
		batch = append(batch, item)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	for _, item := range batch {
		if r.delayed(item.id) {
			continue
		}
		err = r.deliver(ctx, item)
		if err != nil {
			r.scheduleRetry(item.id, item.attempts+1)
			r.logger.ErrorContext(ctx, "outbox publish failed", slog.Int64("id", item.id), slog.Any("error", err))
			if _, updateErr := tx.Exec(ctx, "UPDATE outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1", item.id, err.Error()); updateErr != nil {
				return updateErr
			}
			continue
		}
		r.clearRetry(item.id)
		if _, updateErr := tx.Exec(ctx, "UPDATE outbox SET published_at = now(), last_error = NULL WHERE id = $1", item.id); updateErr != nil {
			return updateErr
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	r.updatePending(ctx)
	return nil
}

func (r *Relay) updatePending(ctx context.Context) {
	if r.metrics == nil {
		return
	}
	var pending int64
	if err := r.pool.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE published_at IS NULL").Scan(&pending); err != nil {
		r.logger.WarnContext(ctx, "outbox pending count failed", slog.Any("error", err))
		return
	}
	r.metrics.SetOutboxPending(int(pending))
}

func (r *Relay) deliver(ctx context.Context, item row) error {
	callCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	switch item.kind {
	case "publish":
		return r.publisher.Publish(callCtx, item.target, item.payload)
	case "xadd":
		return r.publisher.Enqueue(callCtx, item.target, string(item.payload))
	default:
		return fmt.Errorf("unknown outbox kind %q", item.kind)
	}
}

func (r *Relay) delayed(id int64) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	until, ok := r.retryAt[id]
	return ok && time.Now().Before(until)
}

func (r *Relay) scheduleRetry(id int64, attempts int32) {
	delay := 100 * time.Millisecond
	for range min(attempts-1, 5) {
		delay *= 2
	}
	if delay > 5*time.Second {
		delay = 5 * time.Second
	}
	r.mu.Lock()
	r.retryAt[id] = time.Now().Add(delay)
	r.mu.Unlock()
}

func (r *Relay) clearRetry(id int64) {
	r.mu.Lock()
	delete(r.retryAt, id)
	r.mu.Unlock()
}
