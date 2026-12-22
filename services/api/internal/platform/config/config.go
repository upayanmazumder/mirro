package config

import (
	"crypto/ed25519"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Environment                                          string
	LogLevel                                             slog.Level
	DatabaseURL, ValkeyURL                               string
	HTTPAddr, InternalAddr, MetricsAddr                  string
	PublicURL, APIPublicURL, SyncPublicURL, SyncGRPCAddr string
	AllowedOrigins                                       []string
	AllowedOriginPattern                                 *regexp.Regexp
	ClientIPHeader                                       string
	InternalToken, RealtimeTicketSecret, CursorKey       string
	GithubClientID, GithubClientSecret                   string
	DemoPassword                                         string
	EvalHooksEnabled, SeedDemo                           bool
	OTLPEndpoint                                         string
	AccessTokenKey                                       ed25519.PrivateKey
	AccessTokenPreviousPublicKey                         ed25519.PublicKey
	AccessTokenTTL, RefreshTokenTTL                      time.Duration
}

var headerName = regexp.MustCompile(`^[A-Za-z0-9-]*$`)

func Load(get func(string) string) (Config, error) {
	var c Config
	value := func(key, fallback string) string {
		if v := get(key); v != "" {
			return v
		}
		return fallback
	}
	c.Environment = value("MIRRO_ENV", "development")
	if c.Environment != "development" && c.Environment != "production" {
		return c, fmt.Errorf("invalid MIRRO_ENV")
	}
	if err := c.LogLevel.UnmarshalText([]byte(value("MIRRO_LOG_LEVEL", "info"))); err != nil {
		return c, fmt.Errorf("MIRRO_LOG_LEVEL: %w", err)
	}
	c.DatabaseURL = get("MIRRO_DATABASE_URL")
	c.ValkeyURL = value("MIRRO_VALKEY_URL", "redis://valkey:6379")
	for key, raw := range map[string]string{"MIRRO_DATABASE_URL": c.DatabaseURL, "MIRRO_VALKEY_URL": c.ValkeyURL} {
		u, err := url.Parse(raw)
		if err != nil || u.Host == "" || (key == "MIRRO_DATABASE_URL" && u.Scheme != "postgres" && u.Scheme != "postgresql") || (key == "MIRRO_VALKEY_URL" && u.Scheme != "redis" && u.Scheme != "rediss") {
			return c, fmt.Errorf("invalid %s", key)
		}
	}
	c.HTTPAddr = value("MIRRO_HTTP_ADDR", ":8080")
	c.InternalAddr = value("MIRRO_INTERNAL_ADDR", ":8081")
	c.MetricsAddr = value("MIRRO_METRICS_ADDR", ":9090")
	for _, addr := range []string{c.HTTPAddr, c.InternalAddr, c.MetricsAddr} {
		_, port, err := net.SplitHostPort(addr)
		if err != nil {
			return c, fmt.Errorf("invalid listener: %w", err)
		}
		n, err := strconv.Atoi(port)
		if err != nil || n < 0 || n > 65535 {
			return c, fmt.Errorf("invalid listener port")
		}
	}
	c.PublicURL = value("MIRRO_PUBLIC_URL", "http://localhost:5173")
	c.APIPublicURL = value("MIRRO_API_PUBLIC_URL", "http://localhost:5173")
	c.SyncPublicURL = value("MIRRO_SYNC_PUBLIC_URL", "ws://localhost:8090")
	c.SyncGRPCAddr = value("MIRRO_SYNC_GRPC_ADDR", "sync:50051")
	for _, raw := range []string{c.PublicURL, c.APIPublicURL, c.SyncPublicURL} {
		u, err := url.Parse(raw)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "ws" && u.Scheme != "wss") {
			return c, fmt.Errorf("invalid public URL")
		}
	}
	if _, _, err := net.SplitHostPort(c.SyncGRPCAddr); err != nil {
		return c, fmt.Errorf("invalid MIRRO_SYNC_GRPC_ADDR: %w", err)
	}
	c.AllowedOrigins = strings.Split(value("MIRRO_ALLOWED_ORIGINS", c.PublicURL), ",")
	for i, origin := range c.AllowedOrigins {
		origin = strings.TrimSpace(origin)
		u, err := url.Parse(origin)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return c, fmt.Errorf("invalid allowed origin")
		}
		c.AllowedOrigins[i] = origin
	}
	if raw := get("MIRRO_ALLOWED_ORIGIN_PATTERN"); raw != "" {
		if !strings.HasPrefix(raw, "^") || !strings.HasSuffix(raw, "$") {
			return c, fmt.Errorf("origin pattern must be anchored")
		}
		pattern, err := regexp.Compile(raw)
		if err != nil {
			return c, fmt.Errorf("origin pattern: %w", err)
		}
		c.AllowedOriginPattern = pattern
	}
	c.InternalToken = get("MIRRO_INTERNAL_TOKEN")
	c.RealtimeTicketSecret = get("MIRRO_REALTIME_TICKET_SECRET")
	c.CursorKey = get("MIRRO_CURSOR_KEY")
	for key, v := range map[string]string{"MIRRO_INTERNAL_TOKEN": c.InternalToken, "MIRRO_REALTIME_TICKET_SECRET": c.RealtimeTicketSecret, "MIRRO_CURSOR_KEY": c.CursorKey} {
		if v == "" {
			return c, fmt.Errorf("missing %s", key)
		}
	}
	c.GithubClientID = get("MIRRO_GITHUB_CLIENT_ID")
	c.GithubClientSecret = get("MIRRO_GITHUB_CLIENT_SECRET")
	if (c.GithubClientID == "") != (c.GithubClientSecret == "") {
		return c, fmt.Errorf("GitHub credentials must be configured together")
	}
	c.DemoPassword = get("MIRRO_DEMO_PASSWORD")
	var err error
	c.AccessTokenKey, err = parsePrivateKey(get("MIRRO_ACCESS_TOKEN_KEY"))
	if err != nil {
		return c, fmt.Errorf("invalid MIRRO_ACCESS_TOKEN_KEY")
	}
	if raw := get("MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY"); raw != "" {
		c.AccessTokenPreviousPublicKey, err = parsePublicKey(raw)
		if err != nil {
			return c, fmt.Errorf("invalid MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY")
		}
	}
	c.AccessTokenTTL, err = parsePositiveDuration(value("MIRRO_ACCESS_TOKEN_TTL", "10m"), "MIRRO_ACCESS_TOKEN_TTL")
	if err != nil {
		return c, err
	}
	c.RefreshTokenTTL, err = parsePositiveDuration(value("MIRRO_REFRESH_TOKEN_TTL", "720h"), "MIRRO_REFRESH_TOKEN_TTL")
	if err != nil {
		return c, err
	}
	c.ClientIPHeader = strings.TrimSpace(get("MIRRO_CLIENT_IP_HEADER"))
	if !headerName.MatchString(c.ClientIPHeader) {
		return c, fmt.Errorf("invalid MIRRO_CLIENT_IP_HEADER")
	}
	c.EvalHooksEnabled, err = strconv.ParseBool(value("MIRRO_EVAL_HOOKS_ENABLED", "false"))
	if err != nil {
		return c, fmt.Errorf("MIRRO_EVAL_HOOKS_ENABLED: %w", err)
	}
	c.SeedDemo, err = strconv.ParseBool(value("MIRRO_SEED_DEMO", "false"))
	if err != nil {
		return c, fmt.Errorf("MIRRO_SEED_DEMO: %w", err)
	}
	if c.SeedDemo && c.DemoPassword == "" {
		return c, fmt.Errorf("missing MIRRO_DEMO_PASSWORD")
	}
	c.OTLPEndpoint = get("OTEL_EXPORTER_OTLP_ENDPOINT")
	if c.OTLPEndpoint != "" {
		u, e := url.Parse(c.OTLPEndpoint)
		if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return c, fmt.Errorf("invalid OTEL_EXPORTER_OTLP_ENDPOINT")
		}
	}
	return c, nil
}

func decodePEM(raw string) ([]byte, error) {
	data, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		data, err = base64.RawStdEncoding.DecodeString(raw)
	}
	if err != nil {
		return nil, err
	}
	return data, nil
}

func parsePrivateKey(raw string) (ed25519.PrivateKey, error) {
	data, err := decodePEM(raw)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, fmt.Errorf("missing PEM block")
	}
	key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	private, ok := key.(ed25519.PrivateKey)
	if !ok {
		return nil, fmt.Errorf("not an Ed25519 private key")
	}
	return private, nil
}

func parsePublicKey(raw string) (ed25519.PublicKey, error) {
	data, err := decodePEM(raw)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, fmt.Errorf("missing PEM block")
	}
	key, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	public, ok := key.(ed25519.PublicKey)
	if !ok {
		return nil, fmt.Errorf("not an Ed25519 public key")
	}
	return public, nil
}

func parsePositiveDuration(raw, key string) (time.Duration, error) {
	duration, err := time.ParseDuration(raw)
	if err != nil || duration <= 0 {
		return 0, fmt.Errorf("invalid %s", key)
	}
	return duration, nil
}
