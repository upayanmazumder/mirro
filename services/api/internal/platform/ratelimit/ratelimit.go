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
	n, err := fixedWindow.Exec(ctx, l.client, []string{rateKey(scope, key)}, []string{fmt.Sprint(window.Milliseconds())}).AsInt64()
	return n <= limit, err
}

// Remember adds member to the set under scope and key and keeps the set for ttl after the last addition.
func (l *Limiter) Remember(ctx context.Context, scope, key, member string, ttl time.Duration) error {
	k := rateKey(scope, key)
	for _, result := range l.client.DoMulti(ctx,
		l.client.B().Sadd().Key(k).Member(member).Build(),
		l.client.B().Pexpire().Key(k).Milliseconds(ttl.Milliseconds()).Build(),
	) {
		if err := result.Error(); err != nil {
			return err
		}
	}
	return nil
}

// Knows reports whether Remember stored member under scope and key.
func (l *Limiter) Knows(ctx context.Context, scope, key, member string) (bool, error) {
	return l.client.Do(ctx, l.client.B().Sismember().Key(rateKey(scope, key)).Member(member).Build()).AsBool()
}

func rateKey(scope, key string) string { return "mirro:rl:" + scope + ":" + key }
