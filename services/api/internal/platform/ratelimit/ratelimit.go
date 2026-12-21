package ratelimit

import (
	"context"
	"fmt"
	"time"

	vk "github.com/valkey-io/valkey-go"
)

var fixedWindow = vk.NewLuaScript(`local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); end; return n`)

type Limiter struct{ client vk.Client }

func New(client vk.Client) *Limiter { return &Limiter{client: client} }
func (l *Limiter) Allow(ctx context.Context, scope, key string, limit int64, window time.Duration) (bool, error) {
	n, err := fixedWindow.Exec(ctx, l.client, []string{"mirro:rl:" + scope + ":" + key}, []string{fmt.Sprint(window.Milliseconds())}).AsInt64()
	return n <= limit, err
}
