package httpapi_test

import (
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/httpapi"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/outbox"
	"github.com/upayanmazumder/mirro/services/api/internal/push"
)

// pushService stands in for a browser push service. Its transport sends every request here,
// so subscriptions keep real push-service endpoints and pass the host check.
type pushService struct {
	server   *httptest.Server
	status   atomic.Int32
	mu       sync.Mutex
	requests []*http.Request
}

func newPushService(t *testing.T) *pushService {
	t.Helper()
	service := &pushService{}
	service.status.Store(http.StatusCreated)
	service.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if len(body) == 0 {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		service.mu.Lock()
		service.requests = append(service.requests, r)
		service.mu.Unlock()
		w.WriteHeader(int(service.status.Load()))
	}))
	t.Cleanup(service.server.Close)
	return service
}

func (s *pushService) RoundTrip(r *http.Request) (*http.Response, error) {
	target, _ := url.Parse(s.server.URL)
	r = r.Clone(r.Context())
	r.URL.Scheme, r.URL.Host = target.Scheme, target.Host
	return http.DefaultTransport.RoundTrip(r)
}

func (s *pushService) received() []*http.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]*http.Request(nil), s.requests...)
}

type quietPublisher struct{}

func (quietPublisher) Publish(context.Context, string, []byte) error { return nil }
func (quietPublisher) Enqueue(context.Context, string, string) error { return nil }

func pushHandler(t *testing.T, pool *pgxpool.Pool, users map[string]uuid.UUID, sender *push.Sender) http.Handler {
	t.Helper()
	handler, err := httpapi.New(config.Config{AllowedOrigins: []string{"https://mirro.example"}}, httpapi.Dependencies{
		Auth: resolver{users: users},
		Push: push.NewHandler(push.NewService(pool, sender)),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func deviceKeys(t *testing.T) (string, string) {
	t.Helper()
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	secret := make([]byte, 16)
	_, _ = rand.Read(secret)
	return base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()), base64.RawURLEncoding.EncodeToString(secret)
}

func subscription(endpoint, p256dh, auth string) string {
	input := apigen.PushSubscriptionInput{Endpoint: endpoint}
	input.Keys.P256dh, input.Keys.Auth = p256dh, auth
	body, err := json.Marshal(input)
	if err != nil {
		panic(err)
	}
	return string(body)
}

func countSubscriptions(t *testing.T, pool *pgxpool.Pool, endpoint string) int {
	t.Helper()
	var count int
	if err := pool.QueryRow(t.Context(), "SELECT count(*) FROM push_subscriptions WHERE endpoint = $1", endpoint).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func TestPushRoutes(t *testing.T) {
	f := newRedesignFixture(t)
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	fake := newPushService(t)
	logger := slog.New(slog.DiscardHandler)
	sender, err := push.NewSender(f.pool, logger, key, "https://mirro.example", &http.Client{Transport: fake})
	if err != nil {
		t.Fatal(err)
	}
	handler := pushHandler(t, f.pool, f.users, sender)

	response := request(t, handler, "GET", "/api/notifications/push", "viewer", "")
	requireStatus(t, response, 200)
	var settings apigen.PushConfig
	if err = json.Unmarshal(response.Body.Bytes(), &settings); err != nil {
		t.Fatal(err)
	}
	if !settings.Enabled || settings.PublicKey == nil || *settings.PublicKey != sender.PublicKey() || len(*settings.PublicKey) != 87 {
		t.Fatalf("settings=%+v", settings)
	}

	p256dh, secret := deviceKeys(t)
	for _, endpoint := range []string{
		"http://fcm.googleapis.com/fcm/send/a",
		"https://127.0.0.1/fcm/send/a",
		"https://fcm.googleapis.com:8443/fcm/send/a",
		"https://user@fcm.googleapis.com/fcm/send/a",
		"https://fcm.googleapis.com.evil.example/a",
		"https://notify.windows.com/a",
		"https://metadata.google.internal/a",
	} {
		requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, p256dh, secret)), 422)
	}
	endpoint := "https://fcm.googleapis.com/fcm/send/device-1"
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, "AAAA", secret)), 422)
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, p256dh, "AAAA")), 422)
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, p256dh, secret)), 204)
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, p256dh, secret)), 204)
	if got := countSubscriptions(t, f.pool, endpoint); got != 1 {
		t.Fatalf("subscriptions=%d", got)
	}

	relay := outbox.NewRelay(f.pool, quietPublisher{}, logger, nil).WithPusher(sender)
	notify := func() {
		t.Helper()
		tx, err := f.pool.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(t.Context()) }()
		if _, err = notification.Notify(t.Context(), tx, notification.Notice{UserID: f.users["viewer"], Kind: notification.KindMention, BoardID: f.board}); err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(t.Context()); err != nil {
			t.Fatal(err)
		}
		if err = relay.Drain(t.Context()); err != nil {
			t.Fatal(err)
		}
		if err = relay.DrainPush(t.Context()); err != nil {
			t.Fatal(err)
		}
	}

	notify()
	sent := fake.received()
	if len(sent) != 1 {
		t.Fatalf("pushes=%d", len(sent))
	}
	if sent[0].URL.Path != "/fcm/send/device-1" || sent[0].Header.Get("Content-Encoding") != "aes128gcm" || !strings.HasPrefix(sent[0].Header.Get("Authorization"), "vapid t=") || !strings.Contains(sent[0].Header.Get("Authorization"), "k="+sender.PublicKey()) {
		t.Fatalf("push request path=%s headers=%v", sent[0].URL.Path, sent[0].Header)
	}
	var pending int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE kind = 'webpush' AND published_at IS NULL").Scan(&pending); err != nil {
		t.Fatal(err)
	}
	if pending != 0 {
		t.Fatalf("pending pushes=%d", pending)
	}

	fake.status.Store(http.StatusGone)
	notify()
	if got := countSubscriptions(t, f.pool, endpoint); got != 0 {
		t.Fatalf("subscription after 410=%d", got)
	}
	var queued int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE kind = 'webpush'").Scan(&queued); err != nil {
		t.Fatal(err)
	}
	notify()
	var after int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE kind = 'webpush'").Scan(&after); err != nil {
		t.Fatal(err)
	}
	if after != queued || len(fake.received()) != 2 {
		t.Fatalf("a person with no devices queued a push: rows %d to %d, pushes %d", queued, after, len(fake.received()))
	}

	second := "https://wns2-par02p.notify.windows.com/w/?token=device-2"
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(second, p256dh, secret)), 204)
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/unsubscribe", "owner", `{"endpoint":"`+second+`"}`), 204)
	if got := countSubscriptions(t, f.pool, second); got != 1 {
		t.Fatalf("another person removed the subscription: %d", got)
	}
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/unsubscribe", "viewer", `{"endpoint":"`+second+`"}`), 204)
	if got := countSubscriptions(t, f.pool, second); got != 0 {
		t.Fatalf("subscription after unsubscribe=%d", got)
	}

	requireStatus(t, request(t, handler, "GET", "/api/notifications/push", "", ""), 401)
	requireStatus(t, request(t, handler, "POST", "/api/notifications/push/subscriptions", "", subscription(endpoint, p256dh, secret)), 401)

	off := pushHandler(t, f.pool, f.users, nil)
	response = request(t, off, "GET", "/api/notifications/push", "viewer", "")
	requireStatus(t, response, 200)
	if strings.TrimSpace(response.Body.String()) != `{"enabled":false,"public_key":null}` {
		t.Fatalf("push off=%s", response.Body.String())
	}
	requireStatus(t, request(t, off, "POST", "/api/notifications/push/subscriptions", "viewer", subscription(endpoint, p256dh, secret)), 503)
}
