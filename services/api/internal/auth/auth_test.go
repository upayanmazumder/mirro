package auth

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
)

const testOrigin = "https://mirro.example"

var suite *testkit.Suite

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	var err error
	suite, err = testkit.Start(ctx)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	code := m.Run()
	ctx, cancel = context.WithTimeout(context.Background(), 20*time.Second)
	if err = suite.Close(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		code = 1
	}
	cancel()
	os.Exit(code)
}

type fixture struct {
	t       *testing.T
	pool    *pgxpool.Pool
	cache   *valkey.Client
	service *Service
	handler *Handler
	cfg     config.Config
	now     time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	cache, err := valkey.Open(suite.ValkeyURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cache.Close)
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{
		AccessTokenKey:  private,
		AccessTokenTTL:  10 * time.Minute,
		RefreshTokenTTL: 30 * 24 * time.Hour,
		AllowedOrigins:  []string{testOrigin},
	}
	f := &fixture{t: t, pool: pool, cache: cache, cfg: cfg, now: time.Now().UTC()}
	service, err := NewService(cfg, NewStore(pool), ratelimit.New(cache.Client))
	if err != nil {
		t.Fatal(err)
	}
	service.now = func() time.Time { return f.now }
	f.service = service
	f.handler = NewHandler(service, nil, nil)
	return f
}

func uniqueIP() string {
	id := uuid.New()
	return net.IP(id[:4]).String()
}

func uniqueEmail(label string) string {
	return label + "-" + uuid.NewString() + "@example.com"
}

func requestWithOrigin(method, path, origin, token string) *http.Request {
	r := httptest.NewRequest(method, path, nil)
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	if token != "" {
		r.AddCookie(&http.Cookie{Name: refreshCookieName, Value: token})
	}
	return r
}

func (f *fixture) signup(email, password, name string) apigen.Signup201JSONResponse {
	f.t.Helper()
	response, err := f.signupFrom(uniqueIP(), email, password, name)
	if err != nil {
		f.t.Fatal(err)
	}
	typed, ok := response.(apigen.Signup201JSONResponse)
	if !ok {
		f.t.Fatalf("response %T", response)
	}
	return typed
}

func (f *fixture) signupFrom(ip, email, password, name string) (apigen.SignupResponseObject, error) {
	r := httptest.NewRequest(http.MethodPost, "/api/auth/signup", nil)
	r.RemoteAddr = net.JoinHostPort(ip, "1234")
	body := apigen.SignupInput{Email: types.Email(email), Password: password, Name: name}
	return f.handler.Signup(WithRequest(context.Background(), r), apigen.SignupRequestObject{Body: &body})
}

func (f *fixture) login(email, password, ip string) (apigen.LoginResponseObject, error) {
	r := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	r.RemoteAddr = net.JoinHostPort(ip, "1234")
	body := apigen.LoginInput{Email: types.Email(email), Password: password}
	return f.handler.Login(WithRequest(context.Background(), r), apigen.LoginRequestObject{Body: &body})
}

func cookieToken(t *testing.T, setCookie *string) string {
	t.Helper()
	if setCookie == nil {
		t.Fatal("missing Set-Cookie")
	}
	cookie, err := http.ParseSetCookie(*setCookie)
	if err != nil {
		t.Fatal(err)
	}
	return cookie.Value
}

func sessionToken(t *testing.T, response apigen.LoginResponseObject) (apigen.Session, string) {
	t.Helper()
	typed, ok := response.(apigen.Login200JSONResponse)
	if !ok {
		t.Fatalf("response %T", response)
	}
	return typed.Body, cookieToken(t, typed.Headers.SetCookie)
}
