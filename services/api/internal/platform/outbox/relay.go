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

// Pusher sends a queued Web Push. Its error means a retry can succeed.
type Pusher interface {
	Deliver(ctx context.Context, target string, payload []byte) error
}

// maxPushAttempts stops retries for a push service that stays down, because a late push has little value.
const maxPushAttempts = 5

type Relay struct {
	pool      *pgxpool.Pool
	publisher Publisher
	pusher    Pusher
	logger    *slog.Logger
	interval  time.Duration
	mu        sync.Mutex
	retryAt   map[int64]time.Time
	metrics   *obs.Metrics
}

func NewRelay(pool *pgxpool.Pool, publisher Publisher, logger *slog.Logger, metrics *obs.Metrics) *Relay {
	return &Relay{pool: pool, publisher: publisher, logger: logger, interval: time.Second, retryAt: map[int64]time.Time{}, metrics: metrics}
}

// WithPusher turns on delivery of webpush rows. Without a pusher the relay drops them.
func (r *Relay) WithPusher(pusher Pusher) *Relay {
	r.pusher = pusher
	return r
}

func (r *Relay) Run(ctx context.Context) error {
	notifications := make(chan struct{}, 1)
	pushes := make(chan struct{}, 1)
	go r.listen(ctx, notifications, pushes)
	// Pushes wait on slow push services, so they drain apart from the realtime events.
	go r.loop(ctx, pushes, r.DrainPush)
	r.loop(ctx, notifications, r.Drain)
	return ctx.Err()
}

func (r *Relay) loop(ctx context.Context, signal <-chan struct{}, drain func(context.Context) error) {
	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-signal:
		case <-ticker.C:
		}
		if err := drain(ctx); err != nil && !errors.Is(err, context.Canceled) {
			r.logger.ErrorContext(ctx, "outbox drain failed", slog.Any("error", err))
		}
	}
}

func (r *Relay) listen(ctx context.Context, signals ...chan<- struct{}) {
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
		for _, signal := range signals {
			select {
			case signal <- struct{}{}:
			default:
			}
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

const (
	eventQuery = "SELECT id, kind, target, payload, attempts FROM outbox WHERE published_at IS NULL AND kind <> 'webpush' ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED"
	pushQuery  = "SELECT id, kind, target, payload, attempts FROM outbox WHERE published_at IS NULL AND kind = 'webpush' ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED"
	// pushBatch rows send at the same time, so one slow push service delays only a few pushes.
	pushBatch = 4
)

// Drain delivers pending publish and xadd rows in id order.
func (r *Relay) Drain(ctx context.Context) error {
	return r.drain(ctx, false, eventQuery)
}

// DrainPush sends up to pushBatch pending webpush rows at the same time.
func (r *Relay) DrainPush(ctx context.Context) error {
	return r.drain(ctx, true, pushQuery, pushBatch)
}

func (r *Relay) drain(ctx context.Context, parallel bool, query string, args ...any) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	rows, err := tx.Query(ctx, query, args...)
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
		if !r.delayed(item.id) {
			batch = append(batch, item)
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	results := make([]error, len(batch))
	if parallel {
		var wg sync.WaitGroup
		for i, item := range batch {
			wg.Go(func() { results[i] = r.deliver(ctx, item) })
		}
		wg.Wait()
	} else {
		// Events keep their order, because a client applies them in the order they arrive.
		for i, item := range batch {
			results[i] = r.deliver(ctx, item)
		}
	}
	for i, item := range batch {
		if err = r.record(ctx, tx, item, results[i]); err != nil {
			return err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	r.updatePending(ctx)
	return nil
}

func (r *Relay) record(ctx context.Context, tx pgx.Tx, item row, deliverErr error) error {
	if deliverErr == nil {
		r.clearRetry(item.id)
		_, err := tx.Exec(ctx, "UPDATE outbox SET published_at = now(), last_error = NULL WHERE id = $1", item.id)
		return err
	}
	r.scheduleRetry(item.id, item.attempts+1)
	r.logger.ErrorContext(ctx, "outbox publish failed", slog.Int64("id", item.id), slog.Any("error", deliverErr))
	query := "UPDATE outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1"
	if item.kind == "webpush" && item.attempts+1 >= maxPushAttempts {
		r.clearRetry(item.id)
		query = "UPDATE outbox SET attempts = attempts + 1, last_error = $2, published_at = now() WHERE id = $1"
	}
	_, err := tx.Exec(ctx, query, item.id, deliverErr.Error())
	return err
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
	timeout := 5 * time.Second
	if item.kind == "webpush" {
		// One row can go to several devices, and each push service answers in its own time.
		timeout = 30 * time.Second
	}
	callCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	switch item.kind {
	case "webpush":
		if r.pusher == nil {
			return nil
		}
		return r.pusher.Deliver(callCtx, item.target, item.payload)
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
