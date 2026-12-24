package config

import (
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/caarlos0/env/v11"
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
	GoogleClientID, GoogleClientSecret                   string
	DemoPassword                                         string
	EvalHooksEnabled, SeedDemo                           bool
	OTLPEndpoint                                         string
	AccessTokenKey                                       ed25519.PrivateKey
	AccessTokenPreviousPublicKey                         ed25519.PublicKey
	AccessTokenTTL, RefreshTokenTTL                      time.Duration
	// VAPIDKey signs Web Push requests. Nil turns push off.
	VAPIDKey *ecdsa.PrivateKey
}

var headerName = regexp.MustCompile(`^[A-Za-z0-9-]*$`)

// errInvalid marks values whose parse error must not leak details.
var errInvalid = errors.New("invalid value")

type privateKey ed25519.PrivateKey

func (k *privateKey) UnmarshalText(text []byte) error {
	key, err := parsePrivateKey(string(text))
	if err != nil {
		return errInvalid
	}
	*k = privateKey(key)
	return nil
}

type publicKey ed25519.PublicKey

func (k *publicKey) UnmarshalText(text []byte) error {
	key, err := parsePublicKey(string(text))
	if err != nil {
		return errInvalid
	}
	*k = publicKey(key)
	return nil
}

type vapidKey struct{ key *ecdsa.PrivateKey }

func (k *vapidKey) UnmarshalText(text []byte) error {
	key, err := parseVAPIDKey(string(text))
	if err != nil {
		return errInvalid
	}
	k.key = key
	return nil
}

type positiveDuration time.Duration

func (d *positiveDuration) UnmarshalText(text []byte) error {
	duration, err := time.ParseDuration(string(text))
	if err != nil || duration <= 0 {
		return errInvalid
	}
	*d = positiveDuration(duration)
	return nil
}

type listeners struct {
	HTTPAddr     string `env:"MIRRO_HTTP_ADDR" envDefault:":8080"`
	InternalAddr string `env:"MIRRO_INTERNAL_ADDR" envDefault:":8081"`
	MetricsAddr  string `env:"MIRRO_METRICS_ADDR" envDefault:":9090"`
}

// raw mirrors the environment. Fields appear in the order their errors are reported.
// Empty values count as unset, so defaults apply and optional values stay zero.
type raw struct {
	Environment                  string     `env:"MIRRO_ENV" envDefault:"development"`
	LogLevel                     slog.Level `env:"MIRRO_LOG_LEVEL" envDefault:"info"`
	DatabaseURL                  string     `env:"MIRRO_DATABASE_URL"`
	ValkeyURL                    string     `env:"MIRRO_VALKEY_URL" envDefault:"redis://valkey:6379"`
	Listeners                    listeners
	PublicURL                    string           `env:"MIRRO_PUBLIC_URL" envDefault:"http://localhost:5173"`
	APIPublicURL                 string           `env:"MIRRO_API_PUBLIC_URL" envDefault:"http://localhost:5173"`
	SyncPublicURL                string           `env:"MIRRO_SYNC_PUBLIC_URL" envDefault:"ws://localhost:8090"`
	SyncGRPCAddr                 string           `env:"MIRRO_SYNC_GRPC_ADDR" envDefault:"sync:50051"`
	AllowedOrigins               string           `env:"MIRRO_ALLOWED_ORIGINS"`
	AllowedOriginPattern         string           `env:"MIRRO_ALLOWED_ORIGIN_PATTERN"`
	InternalToken                string           `env:"MIRRO_INTERNAL_TOKEN"`
	RealtimeTicketSecret         string           `env:"MIRRO_REALTIME_TICKET_SECRET"`
	CursorKey                    string           `env:"MIRRO_CURSOR_KEY"`
	GithubClientID               string           `env:"MIRRO_GITHUB_CLIENT_ID"`
	GithubClientSecret           string           `env:"MIRRO_GITHUB_CLIENT_SECRET"`
	GoogleClientID               string           `env:"MIRRO_GOOGLE_CLIENT_ID"`
	GoogleClientSecret           string           `env:"MIRRO_GOOGLE_CLIENT_SECRET"`
	DemoPassword                 string           `env:"MIRRO_DEMO_PASSWORD"`
	AccessTokenKey               privateKey       `env:"MIRRO_ACCESS_TOKEN_KEY"`
	AccessTokenPreviousPublicKey publicKey        `env:"MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY"`
	AccessTokenTTL               positiveDuration `env:"MIRRO_ACCESS_TOKEN_TTL" envDefault:"10m"`
	RefreshTokenTTL              positiveDuration `env:"MIRRO_REFRESH_TOKEN_TTL" envDefault:"720h"`
	VAPIDKey                     vapidKey         `env:"MIRRO_VAPID_PRIVATE_KEY"`
	ClientIPHeader               string           `env:"MIRRO_CLIENT_IP_HEADER"`
	EvalHooksEnabled             bool             `env:"MIRRO_EVAL_HOOKS_ENABLED" envDefault:"false"`
	SeedDemo                     bool             `env:"MIRRO_SEED_DEMO" envDefault:"false"`
	OTLPEndpoint                 string           `env:"OTEL_EXPORTER_OTLP_ENDPOINT"`
}

// Environ returns the process environment as a map for Load.
func Environ() map[string]string {
	return env.ToMap(os.Environ())
}

// HTTPAddr returns the public listener address without validating the rest of the configuration.
func HTTPAddr(environ map[string]string) (string, error) {
	var l listeners
	if err := parse(&l, environ); err != nil {
		return "", err
	}
	return l.HTTPAddr, nil
}

func parse(target any, environ map[string]string) error {
	err := env.ParseWithOptions(target, env.Options{Environment: environ})
	if err == nil {
		return nil
	}
	var aggregate env.AggregateError
	if !errors.As(err, &aggregate) || len(aggregate.Errors) == 0 {
		return err
	}
	var parseErr env.ParseError
	if !errors.As(aggregate.Errors[0], &parseErr) {
		return aggregate.Errors[0]
	}
	field, ok := reflect.TypeFor[raw]().FieldByName(parseErr.Name)
	if !ok {
		return parseErr.Err
	}
	key := field.Tag.Get("env")
	if errors.Is(parseErr.Err, errInvalid) {
		return fmt.Errorf("invalid %s", key)
	}
	return fmt.Errorf("%s: %w", key, parseErr.Err)
}

func Load(environ map[string]string) (Config, error) {
	var r raw
	var c Config
	if err := parse(&r, environ); err != nil {
		return c, err
	}
	c.Environment = r.Environment
	if c.Environment != "development" && c.Environment != "production" {
		return c, fmt.Errorf("invalid MIRRO_ENV")
	}
	c.LogLevel = r.LogLevel
	c.DatabaseURL = r.DatabaseURL
	c.ValkeyURL = r.ValkeyURL
	for _, check := range []struct {
		key, rawURL string
		schemes     []string
	}{
		{"MIRRO_DATABASE_URL", c.DatabaseURL, []string{"postgres", "postgresql"}},
		{"MIRRO_VALKEY_URL", c.ValkeyURL, []string{"redis", "rediss"}},
	} {
		u, err := url.Parse(check.rawURL)
		if err != nil || u.Host == "" || !slices.Contains(check.schemes, u.Scheme) {
			return c, fmt.Errorf("invalid %s", check.key)
		}
	}
	c.HTTPAddr, c.InternalAddr, c.MetricsAddr = r.Listeners.HTTPAddr, r.Listeners.InternalAddr, r.Listeners.MetricsAddr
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
	c.PublicURL, c.APIPublicURL, c.SyncPublicURL, c.SyncGRPCAddr = r.PublicURL, r.APIPublicURL, r.SyncPublicURL, r.SyncGRPCAddr
	for _, rawURL := range []string{c.PublicURL, c.APIPublicURL, c.SyncPublicURL} {
		u, err := url.Parse(rawURL)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "ws" && u.Scheme != "wss") {
			return c, fmt.Errorf("invalid public URL")
		}
	}
	if _, _, err := net.SplitHostPort(c.SyncGRPCAddr); err != nil {
		return c, fmt.Errorf("invalid MIRRO_SYNC_GRPC_ADDR: %w", err)
	}
	origins := r.AllowedOrigins
	if origins == "" {
		origins = c.PublicURL
	}
	c.AllowedOrigins = strings.Split(origins, ",")
	for i, origin := range c.AllowedOrigins {
		origin = strings.TrimSpace(origin)
		u, err := url.Parse(origin)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return c, fmt.Errorf("invalid allowed origin")
		}
		c.AllowedOrigins[i] = origin
	}
	if pattern := r.AllowedOriginPattern; pattern != "" {
		if !strings.HasPrefix(pattern, "^") || !strings.HasSuffix(pattern, "$") {
			return c, fmt.Errorf("origin pattern must be anchored")
		}
		compiled, err := regexp.Compile(pattern)
		if err != nil {
			return c, fmt.Errorf("origin pattern: %w", err)
		}
		c.AllowedOriginPattern = compiled
	}
	c.InternalToken, c.RealtimeTicketSecret, c.CursorKey = r.InternalToken, r.RealtimeTicketSecret, r.CursorKey
	for _, secret := range []struct{ key, value string }{
		{"MIRRO_INTERNAL_TOKEN", c.InternalToken},
		{"MIRRO_REALTIME_TICKET_SECRET", c.RealtimeTicketSecret},
		{"MIRRO_CURSOR_KEY", c.CursorKey},
	} {
		if secret.value == "" {
			return c, fmt.Errorf("missing %s", secret.key)
		}
	}
	c.GithubClientID, c.GithubClientSecret = r.GithubClientID, r.GithubClientSecret
	if (c.GithubClientID == "") != (c.GithubClientSecret == "") {
		return c, fmt.Errorf("GitHub credentials must be configured together")
	}
	c.GoogleClientID, c.GoogleClientSecret = r.GoogleClientID, r.GoogleClientSecret
	if (c.GoogleClientID == "") != (c.GoogleClientSecret == "") {
		return c, fmt.Errorf("MIRRO_GOOGLE_CLIENT_ID and MIRRO_GOOGLE_CLIENT_SECRET must be configured together")
	}
	c.DemoPassword = r.DemoPassword
	if len(r.AccessTokenKey) == 0 {
		return c, fmt.Errorf("invalid MIRRO_ACCESS_TOKEN_KEY")
	}
	c.AccessTokenKey = ed25519.PrivateKey(r.AccessTokenKey)
	c.AccessTokenPreviousPublicKey = ed25519.PublicKey(r.AccessTokenPreviousPublicKey)
	c.AccessTokenTTL = time.Duration(r.AccessTokenTTL)
	c.RefreshTokenTTL = time.Duration(r.RefreshTokenTTL)
	c.VAPIDKey = r.VAPIDKey.key
	c.ClientIPHeader = strings.TrimSpace(r.ClientIPHeader)
	if !headerName.MatchString(c.ClientIPHeader) {
		return c, fmt.Errorf("invalid MIRRO_CLIENT_IP_HEADER")
	}
	c.EvalHooksEnabled, c.SeedDemo = r.EvalHooksEnabled, r.SeedDemo
	if c.SeedDemo && c.DemoPassword == "" {
		return c, fmt.Errorf("missing MIRRO_DEMO_PASSWORD")
	}
	c.OTLPEndpoint = r.OTLPEndpoint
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

func parseVAPIDKey(raw string) (*ecdsa.PrivateKey, error) {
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
	private, ok := key.(*ecdsa.PrivateKey)
	if !ok || private.Curve != elliptic.P256() {
		return nil, fmt.Errorf("not a P-256 private key")
	}
	return private, nil
}
