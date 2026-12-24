package config

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"maps"
	"testing"
)

func encodePrivateKey(t *testing.T, private any) string {
	t.Helper()
	der, err := x509.MarshalPKCS8PrivateKey(private)
	if err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func encodePublicKey(t *testing.T, public ed25519.PublicKey) string {
	t.Helper()
	der, err := x509.MarshalPKIXPublicKey(public)
	if err != nil {
		t.Fatal(err)
	}
	return base64.StdEncoding.EncodeToString(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der}))
}

func testKeys(t *testing.T) (string, string) {
	t.Helper()
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return encodePrivateKey(t, private), encodePublicKey(t, public)
}

func TestParse(t *testing.T) {
	privateKey, publicKey := testKeys(t)
	p256, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	p384, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	vapid, wrongCurve := encodePrivateKey(t, p256), encodePrivateKey(t, p384)
	valid := map[string]string{"MIRRO_DATABASE_URL": "postgres://mirro:mirro@localhost/mirro", "MIRRO_VALKEY_URL": "redis://localhost:6379", "MIRRO_INTERNAL_TOKEN": "test-token", "MIRRO_REALTIME_TICKET_SECRET": "test-secret", "MIRRO_CURSOR_KEY": "test-cursor", "MIRRO_ACCESS_TOKEN_KEY": privateKey}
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
		{"demo-password", "MIRRO_SEED_DEMO", "true", true},
		{"demo-password-set", "MIRRO_DEMO_PASSWORD", "demo", false},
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
		{"google", "MIRRO_GOOGLE_CLIENT_ID", "client", true},
		{"otlp", "OTEL_EXPORTER_OTLP_ENDPOINT", "file:///tmp/traces", true},
		{"valid-otlp", "OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318", false},
		{"missing-access-key", "MIRRO_ACCESS_TOKEN_KEY", "", true},
		{"invalid-access-key", "MIRRO_ACCESS_TOKEN_KEY", "not-base64", true},
		{"public-key-as-private", "MIRRO_ACCESS_TOKEN_KEY", publicKey, true},
		{"previous-key", "MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY", publicKey, false},
		{"invalid-previous-key", "MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY", "not-base64", true},
		{"private-key-as-previous", "MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY", privateKey, true},
		{"access-ttl", "MIRRO_ACCESS_TOKEN_TTL", "soon", true},
		{"access-ttl-zero", "MIRRO_ACCESS_TOKEN_TTL", "0s", true},
		{"refresh-ttl", "MIRRO_REFRESH_TOKEN_TTL", "-1h", true},
		{"valid-ttl", "MIRRO_ACCESS_TOKEN_TTL", "5s", false},
		{"vapid-key", "MIRRO_VAPID_PRIVATE_KEY", vapid, false},
		{"vapid-wrong-curve", "MIRRO_VAPID_PRIVATE_KEY", wrongCurve, true},
		{"vapid-ed25519", "MIRRO_VAPID_PRIVATE_KEY", privateKey, true},
		{"vapid-invalid", "MIRRO_VAPID_PRIVATE_KEY", "not-base64", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			env := map[string]string{}
			maps.Copy(env, valid)
			if tc.key != "" {
				env[tc.key] = tc.value
			}
			cfg, err := Load(env)
			if (err != nil) != tc.fail {
				t.Fatalf("Load error = %v", err)
			}
			if !tc.fail && cfg.HTTPAddr != ":8080" {
				t.Fatal(cfg.HTTPAddr)
			}
			if !tc.fail && tc.name == "valid-ttl" && cfg.AccessTokenTTL.String() != "5s" {
				t.Fatal(cfg.AccessTokenTTL)
			}
			if !tc.fail && (cfg.VAPIDKey != nil) != (tc.name == "vapid-key") {
				t.Fatal("push key state", cfg.VAPIDKey != nil)
			}
		})
	}
}

func TestHTTPAddr(t *testing.T) {
	for _, tc := range []struct {
		name    string
		environ map[string]string
		want    string
	}{
		{"unset", map[string]string{}, ":8080"},
		{"empty", map[string]string{"MIRRO_HTTP_ADDR": ""}, ":8080"},
		{"ignores unrelated config", map[string]string{"MIRRO_HTTP_ADDR": "127.0.0.1:9000", "MIRRO_ENV": "staging"}, "127.0.0.1:9000"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			addr, err := HTTPAddr(tc.environ)
			if err != nil || addr != tc.want {
				t.Fatalf("HTTPAddr = %q, %v", addr, err)
			}
		})
	}
}
