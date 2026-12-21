package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestAIJobWorkerTransitions(t *testing.T) {
	f := newFixture(t)
	job := f.create(t, "owner")
	path := "/internal/ai-jobs/" + job.Id.String()
	for _, step := range []struct {
		suffix, body string
		status       int
	}{
		{"complete", `{"result":{},"changeset":{}}`, 409},
		{"progress", `{"progress":40,"stage":"Thinking"}`, 409},
		{"start", "", 200},
		{"start", "", 409},
		{"fail", `{"code":"ai_provider_unavailable"}`, 200},
		{"fail", `{"code":"ai_provider_unavailable"}`, 409},
		{"complete", `{"result":{},"changeset":{}}`, 409},
	} {
		w := request(t, f.internal, "POST", path+"/"+step.suffix, "test-internal-token", step.body)
		if w.Code != step.status {
			t.Fatalf("%s: %d %s", step.suffix, w.Code, w.Body.String())
		}
	}
	w := request(t, f.public, "GET", "/api/ai-jobs/"+job.Id.String(), "viewer", "")
	var failed apigen.AiJob
	if err := json.Unmarshal(w.Body.Bytes(), &failed); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || failed.Error == nil || *failed.Error != "ai_provider_unavailable" || failed.Status != "failed" || failed.Attempts != 1 || failed.StartedAt == nil || failed.FinishedAt == nil {
		t.Fatalf("failed=%+v status=%d", failed, w.Code)
	}
	canceled := f.create(t, "owner")
	w = request(t, f.public, "POST", "/api/ai-jobs/"+canceled.Id.String()+"/cancel", "owner", "")
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	w = request(t, f.internal, "POST", "/internal/ai-jobs/"+canceled.Id.String()+"/progress", "test-internal-token", `{"progress":90,"stage":"Applying"}`)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"canceled"`) {
		t.Fatalf("cancel check: %d %s", w.Code, w.Body.String())
	}
	w = request(t, f.public, "GET", "/api/ai-jobs/"+uuid.NewString(), "owner", "")
	if w.Code != 404 {
		t.Fatalf("missing job: %d", w.Code)
	}
	w = request(t, f.internal, "GET", path+"/audio", "test-internal-token", "")
	if w.Code != 404 {
		t.Fatalf("missing audio: %d", w.Code)
	}
}

func TestAIJobListFiltersAndCursorScope(t *testing.T) {
	f := newFixture(t)
	f.create(t, "owner")
	f.create(t, "owner")
	path := "/api/boards/" + f.board.String() + "/ai-jobs?limit=1"
	first := request(t, f.public, "GET", path, "viewer", "")
	var page apigen.AiJobList
	if err := json.Unmarshal(first.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if page.NextCursor == nil {
		t.Fatal("missing next cursor")
	}
	for _, tc := range []struct {
		query  string
		status int
	}{
		{"&cursor=invalid", 400},
		{"&kind=summary&cursor=" + *page.NextCursor, 400},
		{"&kind=diagram", 200},
		{"&status=succeeded", 200},
	} {
		w := request(t, f.public, "GET", path+tc.query, "viewer", "")
		if w.Code != tc.status {
			t.Fatalf("query %s: %d %s", tc.query, w.Code, w.Body.String())
		}
		if w.Code == 200 && !strings.Contains(w.Body.String(), `"items":[]`) {
			t.Fatal(w.Body.String())
		}
	}
}

func TestAIJobCreateReplay(t *testing.T) {
	f := newFixture(t)
	path := "/api/boards/" + f.board.String() + "/ai-jobs"
	key := uuid.NewString()
	send := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"kind":"summary","scope":"board"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer owner")
		req.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		f.public.ServeHTTP(w, req)
		return w
	}
	first, second := send(), send()
	var original, replay apigen.AiJob
	if err := json.Unmarshal(first.Body.Bytes(), &original); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(second.Body.Bytes(), &replay); err != nil {
		t.Fatal(err)
	}
	if first.Code != 202 || second.Code != 202 || original.Id != replay.Id || original.Status != replay.Status || second.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatalf("replay: %d %d %s", first.Code, second.Code, second.Body.String())
	}
	var count int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM ai_jobs").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("jobs=%d", count)
	}
}
