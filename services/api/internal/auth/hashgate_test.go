package auth

import (
	"context"
	"sync"
	"testing"
	"time"
)

func TestHashGateRejectsWhenFull(t *testing.T) {
	gate := newHashGate(1, 20*time.Millisecond)
	started := make(chan struct{})
	release := make(chan struct{})
	var holder sync.WaitGroup
	holder.Go(func() {
		_ = gate.run(t.Context(), func() {
			close(started)
			<-release
		})
	})
	<-started
	ran := false
	err := gate.run(t.Context(), func() { ran = true })
	if !isCode(err, "service_unavailable") || ran {
		t.Fatalf("full gate err=%v ran=%v", err, ran)
	}
	close(release)
	holder.Wait()
	if err = gate.run(t.Context(), func() { ran = true }); err != nil || !ran {
		t.Fatalf("released gate err=%v ran=%v", err, ran)
	}
}

func TestHashGateStopsWaitingWhenCanceled(t *testing.T) {
	gate := newHashGate(1, time.Minute)
	started := make(chan struct{})
	release := make(chan struct{})
	var holder sync.WaitGroup
	holder.Go(func() {
		_ = gate.run(t.Context(), func() {
			close(started)
			<-release
		})
	})
	<-started
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := gate.run(ctx, func() {}); err == nil {
		t.Fatal("canceled wait ran")
	}
	close(release)
	holder.Wait()
}

func TestHashGateHoldsAtMostItsSlots(t *testing.T) {
	gate := newHashGate(2, time.Minute)
	var mu sync.Mutex
	active, peak := 0, 0
	var group sync.WaitGroup
	for range 8 {
		group.Go(func() {
			_ = gate.run(t.Context(), func() {
				mu.Lock()
				active++
				peak = max(peak, active)
				mu.Unlock()
				time.Sleep(5 * time.Millisecond)
				mu.Lock()
				active--
				mu.Unlock()
			})
		})
	}
	group.Wait()
	if peak != 2 {
		t.Fatalf("peak=%d", peak)
	}
}
