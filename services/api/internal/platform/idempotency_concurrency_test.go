package platform_test

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

type idempotencyRig struct {
	t       *testing.T
	handler http.Handler
	userID  uuid.UUID
}

func newIdempotencyRig(t *testing.T, next http.Handler) *idempotencyRig {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	rig := &idempotencyRig{t: t}
	if err = pool.QueryRow(t.Context(), "INSERT INTO users (email, name) VALUES ($1, 'Idem') RETURNING id", "idem-"+uuid.NewString()+"@example.com").Scan(&rig.userID); err != nil {
		t.Fatal(err)
	}
	userFrom := func(ctx context.Context) (uuid.UUID, bool) {
		id, ok := ctx.Value(testUserKey{}).(uuid.UUID)
		return id, ok
	}
	rig.handler = idempotency.NewMiddleware(pool, slog.New(slog.DiscardHandler), userFrom, testWriteError).Wrap(next)
	return rig
}

func (r *idempotencyRig) post(ctx context.Context, key string) *httptest.ResponseRecorder {
	r.t.Helper()
	request := httptest.NewRequest(http.MethodPost, "/api/things", strings.NewReader(`{"a":1}`)).WithContext(context.WithValue(ctx, testUserKey{}, r.userID))
	request.Header.Set(idempotency.Header, key)
	recorder := httptest.NewRecorder()
	r.handler.ServeHTTP(recorder, request)
	return recorder
}

func TestIdempotencyRequestDuringFirstReturnsConflict(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	var mu sync.Mutex
	calls := 0
	rig := newIdempotencyRig(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		calls++
		mu.Unlock()
		close(entered)
		<-release
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"x"}`))
	}))
	key := uuid.NewString()
	first := make(chan *httptest.ResponseRecorder, 1)
	go func() { first <- rig.post(t.Context(), key) }()
	<-entered

	second := rig.post(t.Context(), key)
	if second.Code != http.StatusConflict || !strings.Contains(second.Body.String(), "idempotency_in_progress") || second.Header().Get("Retry-After") != "1" {
		t.Fatalf("in-flight status=%d headers=%v body=%s", second.Code, second.Header(), second.Body)
	}
	close(release)
	if recorder := <-first; recorder.Code != http.StatusCreated {
		t.Fatalf("first status=%d body=%s", recorder.Code, recorder.Body)
	}
	replay := rig.post(t.Context(), key)
	if replay.Code != http.StatusCreated || replay.Header().Get("Idempotent-Replayed") != "true" || !strings.Contains(replay.Body.String(), `"id":"x"`) {
		t.Fatalf("replay status=%d headers=%v body=%s", replay.Code, replay.Header(), replay.Body)
	}
	mu.Lock()
	defer mu.Unlock()
	if calls != 1 {
		t.Fatalf("handler calls=%d", calls)
	}
}

func TestIdempotencyStoresResponseWhenClientHangsUp(t *testing.T) {
	calls := 0
	ctx, cancel := context.WithCancel(t.Context())
	rig := newIdempotencyRig(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		cancel()
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"x"}`))
	}))
	key := uuid.NewString()
	rig.post(ctx, key)
	replay := rig.post(t.Context(), key)
	if replay.Code != http.StatusCreated || replay.Header().Get("Idempotent-Replayed") != "true" || calls != 1 {
		t.Fatalf("replay status=%d body=%s calls=%d", replay.Code, replay.Body, calls)
	}
}

func TestIdempotencyReleasesClaimWhenHandlerPanics(t *testing.T) {
	calls := 0
	rig := newIdempotencyRig(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		if calls == 1 {
			panic("boom")
		}
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"x"}`))
	}))
	key := uuid.NewString()
	func() {
		defer func() {
			if recover() == nil {
				t.Fatal("handler panic was swallowed")
			}
		}()
		rig.post(t.Context(), key)
	}()
	retry := rig.post(t.Context(), key)
	if retry.Code != http.StatusCreated || retry.Header().Get("Idempotent-Replayed") != "" || calls != 2 {
		t.Fatalf("retry status=%d headers=%v calls=%d", retry.Code, retry.Header(), calls)
	}
}
