package config

import (
	"maps"
	"testing"
)

func TestParse(t *testing.T) {
	valid := map[string]string{"MIRRO_DATABASE_URL": "postgres://mirro:mirro@localhost/mirro", "MIRRO_VALKEY_URL": "redis://localhost:6379", "MIRRO_INTERNAL_TOKEN": "test-token", "MIRRO_REALTIME_TICKET_SECRET": "test-secret", "MIRRO_CURSOR_KEY": "test-cursor"}
	for _, tc := range []struct {
		name, key, value string
		fail             bool
	}{
		{"defaults", "", "", false},
		{"environment", "MIRRO_ENV", "staging", true},
		{"level", "MIRRO_LOG_LEVEL", "verbose", true},
		{"database", "MIRRO_DATABASE_URL", "", true},
		{"valkey", "MIRRO_VALKEY_URL", "http://localhost", true},
		{"port", "MIRRO_HTTP_ADDR", ":wrong", true},
		{"address", "MIRRO_INTERNAL_ADDR", "missing-port", true},
		{"boolean", "MIRRO_SEED_DEMO", "yes", true},
		{"eval-boolean", "MIRRO_EVAL_HOOKS_ENABLED", "yes", true},
		{"pattern", "MIRRO_ALLOWED_ORIGIN_PATTERN", "unanchored", true},
		{"regex", "MIRRO_ALLOWED_ORIGIN_PATTERN", "^[$", true},
		{"valid-regex", "MIRRO_ALLOWED_ORIGIN_PATTERN", "^https://preview[.]example$", false},
		{"origin", "MIRRO_ALLOWED_ORIGINS", "https://example.com/path", true},
		{"sync-url", "MIRRO_SYNC_PUBLIC_URL", "file:///tmp/sync", true},
		{"api-url", "MIRRO_API_PUBLIC_URL", "file:///tmp/api", true},
		{"sync-grpc", "MIRRO_SYNC_GRPC_ADDR", "sync", true},
		{"token", "MIRRO_INTERNAL_TOKEN", "", true},
		{"github", "MIRRO_GITHUB_CLIENT_ID", "client", true},
		{"otlp", "OTEL_EXPORTER_OTLP_ENDPOINT", "file:///tmp/traces", true},
		{"valid-otlp", "OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := map[string]string{}
			maps.Copy(env, valid)
			if tc.key != "" {
				env[tc.key] = tc.value
			}
			cfg, err := Load(func(k string) string { return env[k] })
			if (err != nil) != tc.fail {
				t.Fatalf("Load error = %v", err)
			}
			if !tc.fail && cfg.HTTPAddr != ":8080" {
				t.Fatal(cfg.HTTPAddr)
			}
		})
	}
}
