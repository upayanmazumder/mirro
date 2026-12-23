package object_test

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
)

func idempotentHandler(f *fixture, owner, boardID uuid.UUID) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/boards/{board_id}/objects", func(w http.ResponseWriter, r *http.Request) {
		var body apigen.CreateObjectInput
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			w.WriteHeader(http.StatusUnprocessableEntity)
			return
		}
		response, err := f.handler.CreateBoardObject(auth.WithIdentity(r.Context(), auth.Identity{UserID: owner}), apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &body})
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if err = response.VisitCreateBoardObjectResponse(w); err != nil {
			w.WriteHeader(http.StatusInternalServerError)
		}
	})
	return idempotency.NewMiddleware(f.pool, slog.New(slog.DiscardHandler), func(context.Context) (uuid.UUID, bool) {
		return owner, true
	}, func(w http.ResponseWriter, _ *http.Request, err error) {
		status := http.StatusInternalServerError
		if domain, ok := errors.AsType[*apperr.Error](err); ok && apperr.Statuses[domain.Code] != 0 {
			status = apperr.Statuses[domain.Code]
		}
		w.WriteHeader(status)
	}).Wrap(mux)
}

func decodeID(t *testing.T, response *httptest.ResponseRecorder) string {
	t.Helper()
	var payload struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	return payload.ID
}

func objectPost(handler http.Handler, boardID uuid.UUID, key, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodPost, "/api/boards/"+boardID.String()+"/objects", strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(idempotency.Header, key)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func TestCreateObjectIdempotency(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	handler := idempotentHandler(f, owner, boardID)
	body := `{"type":"sticky","x":0,"y":0,"w":100,"h":80,"text":"once"}`
	key := uuid.NewString()
	first := objectPost(handler, boardID, key, body)
	if first.Code != http.StatusCreated || decodeID(t, first) != "created-1" {
		t.Fatalf("first status=%d body=%s", first.Code, first.Body)
	}
	second := objectPost(handler, boardID, key, body)
	if second.Code != http.StatusCreated || decodeID(t, second) != decodeID(t, first) || second.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatalf("second status=%d body=%s headers=%v", second.Code, second.Body, second.Header())
	}
	if f.sync.applyCount() != 1 {
		t.Fatalf("apply calls=%d", f.sync.applyCount())
	}

	f.sync.reset()
	concurrentKey := uuid.NewString()
	var group sync.WaitGroup
	statuses := make([]int, 2)
	for i := range statuses {
		group.Go(func() {
			statuses[i] = objectPost(handler, boardID, concurrentKey, body).Code
		})
	}
	group.Wait()
	if statuses[0] != http.StatusCreated && statuses[0] != http.StatusConflict || statuses[1] != http.StatusCreated && statuses[1] != http.StatusConflict {
		t.Fatalf("statuses=%v", statuses)
	}
	if f.sync.applyCount() != 1 {
		t.Fatalf("concurrent apply calls=%d statuses=%v", f.sync.applyCount(), statuses)
	}
}
