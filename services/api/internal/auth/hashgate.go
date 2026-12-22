package auth

import (
	"context"
	"runtime"
	"time"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const (
	// Each password hash holds argonMemory KiB, so a few at a time fit the API memory limit.
	maxHashSlots = 2
	hashWait     = 2 * time.Second
)

// hashGate bounds how many password hashes run at once in one process.
// A caller that cannot get a slot within the wait gets a service_unavailable error.
type hashGate struct {
	slots chan struct{}
	wait  time.Duration
}

func newHashGate(slots int, wait time.Duration) *hashGate {
	return &hashGate{slots: make(chan struct{}, max(slots, 1)), wait: wait}
}

func defaultHashGate() *hashGate {
	return newHashGate(min(runtime.GOMAXPROCS(0), maxHashSlots), hashWait)
}

func (g *hashGate) run(ctx context.Context, work func()) error {
	select {
	case g.slots <- struct{}{}:
	default:
		timer := time.NewTimer(g.wait)
		defer timer.Stop()
		select {
		case g.slots <- struct{}{}:
		case <-ctx.Done():
			return ctx.Err()
		case <-timer.C:
			return apperr.ServiceUnavailable()
		}
	}
	defer func() { <-g.slots }()
	work()
	return nil
}

func (g *hashGate) hash(ctx context.Context, password string) (encoded string, err error) {
	if gateErr := g.run(ctx, func() { encoded, err = HashPassword(password) }); gateErr != nil {
		return "", gateErr
	}
	return encoded, err
}

func (g *hashGate) verify(ctx context.Context, password, encoded string) (ok bool, err error) {
	if gateErr := g.run(ctx, func() { ok, err = VerifyPassword(password, encoded) }); gateErr != nil {
		return false, gateErr
	}
	return ok, err
}
