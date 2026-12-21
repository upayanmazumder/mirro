package main

import (
	"context"
	"errors"
	"log/slog"
	"testing"
)

func TestSeedOrderAndFailure(t *testing.T) {
	var order []int
	want := errors.New("failed")
	err := seed(t.Context(), slog.New(slog.DiscardHandler), []seeder{func(context.Context) error { order = append(order, 1); return nil }, func(context.Context) error { order = append(order, 2); return want }, func(context.Context) error { order = append(order, 3); return nil }})
	if !errors.Is(err, want) || len(order) != 2 || order[0] != 1 || order[1] != 2 {
		t.Fatalf("order=%v error=%v", order, err)
	}
	if err = seed(t.Context(), slog.New(slog.DiscardHandler), nil); err != nil {
		t.Fatal(err)
	}
}
