package platform_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

type testUserKey struct{}

func testWriteError(w http.ResponseWriter, _ *http.Request, err error) {
	code := "internal_error"
	status := http.StatusInternalServerError
	if domain, ok := errors.AsType[*apperr.Error](err); ok {
		code = domain.Code
		status = apperr.Statuses[code]
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if encodeErr := json.NewEncoder(w).Encode(map[string]string{"code": code}); encodeErr != nil {
		panic(encodeErr)
	}
}

func TestIdempotencyMiddleware(t *testing.T) {
	ctx := t.Context()
	rawURL := suite.Database(t)
	pool, err := postgres.Open(ctx, rawURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var userID uuid.UUID
	if err = pool.QueryRow(ctx, "INSERT INTO users (email, name) VALUES ($1, 'Idem') RETURNING id", "idem-"+uuid.NewString()+"@example.com").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	userFrom := func(ctx context.Context) (uuid.UUID, bool) {
		id, ok := ctx.Value(testUserKey{}).(uuid.UUID)
		return id, ok
	}
	calls := 0
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"x"}`))
	})
	handler := idempotency.NewMiddleware(pool, slog.New(slog.DiscardHandler), userFrom, testWriteError).Wrap(next)
	key := uuid.NewString()
	send := func(key, body string, withUser bool, method string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, "/api/things", strings.NewReader(body))
		if key != "" {
			request.Header.Set(idempotency.Header, key)
		}
		if withUser {
			request = request.WithContext(context.WithValue(request.Context(), testUserKey{}, userID))
		}
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		return recorder
	}
	first := send(key, `{"a":1}`, true, http.MethodPost)
	if first.Code != http.StatusCreated || !sameJSON(t, first.Body.Bytes(), []byte(`{"id":"x"}`)) || calls != 1 {
		t.Fatalf("first status=%d body=%s calls=%d", first.Code, first.Body, calls)
	}
	var stored string
	if err = pool.QueryRow(ctx, "SELECT key || response::text FROM idempotency_keys WHERE user_id = $1 AND status = 201 AND path = '/api/things'", userID).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stored, key) || strings.Contains(stored, `"id"`) {
		t.Fatalf("stored row holds the key or the plain response: %s", stored)
	}
	replay := send(key, `{"a":1}`, true, http.MethodPost)
	if replay.Code != http.StatusCreated || !sameJSON(t, replay.Body.Bytes(), []byte(`{"id":"x"}`)) || replay.Header().Get("Idempotent-Replayed") != "true" || calls != 1 {
		t.Fatalf("replay status=%d headers=%v body=%s calls=%d", replay.Code, replay.Header(), replay.Body, calls)
	}
	mismatch := send(key, `{"a":2}`, true, http.MethodPost)
	if mismatch.Code != http.StatusUnprocessableEntity || !strings.Contains(mismatch.Body.String(), "idempotency_key_mismatch") || calls != 1 {
		t.Fatalf("mismatch status=%d body=%s", mismatch.Code, mismatch.Body)
	}
	pendingKey := uuid.NewString()
	if _, _, err = idempotency.Claim(ctx, pool, userID, pendingKey, http.MethodPost, "/api/things", idempotency.Hash(http.MethodPost, "/api/things", []byte(`{"a":1}`))); err != nil {
		t.Fatal(err)
	}
	pending := send(pendingKey, `{"a":1}`, true, http.MethodPost)
	if pending.Code != http.StatusConflict || !strings.Contains(pending.Body.String(), "idempotency_in_progress") || calls != 1 {
		t.Fatalf("pending status=%d body=%s", pending.Code, pending.Body)
	}
	invalid := send("not-a-uuid", `{}`, true, http.MethodPost)
	if invalid.Code != http.StatusUnprocessableEntity || !strings.Contains(invalid.Body.String(), "validation_error") || calls != 1 {
		t.Fatalf("invalid status=%d body=%s", invalid.Code, invalid.Body)
	}
	noKey := send("", `{}`, true, http.MethodPost)
	if noKey.Code != http.StatusCreated || calls != 2 {
		t.Fatalf("no key status=%d calls=%d", noKey.Code, calls)
	}
	get := send(uuid.NewString(), `{}`, true, http.MethodGet)
	if get.Code != http.StatusCreated || calls != 3 {
		t.Fatalf("get status=%d calls=%d", get.Code, calls)
	}
	anonymous := send(uuid.NewString(), `{}`, false, http.MethodPost)
	if anonymous.Code != http.StatusCreated || calls != 4 {
		t.Fatalf("anonymous status=%d calls=%d", anonymous.Code, calls)
	}

	noContent := idempotency.NewMiddleware(pool, slog.New(slog.DiscardHandler), userFrom, testWriteError).Wrap(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	ncKey := uuid.NewString()
	for i := range 2 {
		request := httptest.NewRequest(http.MethodPost, "/api/none", nil)
		request.Header.Set(idempotency.Header, ncKey)
		request = request.WithContext(context.WithValue(request.Context(), testUserKey{}, userID))
		recorder := httptest.NewRecorder()
		noContent.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusNoContent || recorder.Body.Len() != 0 {
			t.Fatalf("attempt %d status=%d body=%s", i, recorder.Code, recorder.Body)
		}
	}
	writeOnly := idempotency.NewMiddleware(pool, slog.New(slog.DiscardHandler), userFrom, testWriteError).Wrap(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	request := httptest.NewRequest(http.MethodPost, "/api/write", strings.NewReader("x"))
	request.Header.Set(idempotency.Header, uuid.NewString())
	request = request.WithContext(context.WithValue(request.Context(), testUserKey{}, userID))
	recorder := httptest.NewRecorder()
	writeOnly.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK || recorder.Body.String() != `{"ok":true}` {
		t.Fatalf("write-only status=%d body=%s", recorder.Code, recorder.Body)
	}
	badBody := idempotency.NewMiddleware(pool, slog.New(slog.DiscardHandler), userFrom, testWriteError).Wrap(next)
	request = httptest.NewRequest(http.MethodPost, "/api/things", errorReader{})
	request.Header.Set(idempotency.Header, uuid.NewString())
	request = request.WithContext(context.WithValue(request.Context(), testUserKey{}, userID))
	recorder = httptest.NewRecorder()
	badBody.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("read error status=%d body=%s", recorder.Code, recorder.Body)
	}

	if _, err = pool.Exec(ctx, "UPDATE idempotency_keys SET created_at = now() - interval '25 hours' WHERE user_id = $1 AND status = 201 AND path = '/api/things'", userID); err != nil {
		t.Fatal(err)
	}
	removed, err := idempotency.Cleanup(ctx, pool)
	if err != nil || removed != 1 {
		t.Fatalf("cleanup removed=%d err=%v", removed, err)
	}
	if err = idempotency.Record(ctx, pool, userID, uuid.NewString(), http.MethodPost, "/x", []byte("h"), 200, []byte("{bad")); err == nil {
		t.Fatal("invalid JSON recorded")
	}
	if err = idempotency.Record(ctx, pool, userID, uuid.NewString(), http.MethodPost, "/x", []byte("h"), 200, nil); err != nil {
		t.Fatal(err)
	}
}

func sameJSON(t *testing.T, left, right []byte) bool {
	t.Helper()
	var l, r any
	if err := json.Unmarshal(left, &l); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(right, &r); err != nil {
		t.Fatal(err)
	}
	return reflect.DeepEqual(l, r)
}

type errorReader struct{}

func (errorReader) Read([]byte) (int, error) { return 0, fmt.Errorf("read failed") }
func (errorReader) Close() error             { return nil }

var _ io.Reader = errorReader{}
