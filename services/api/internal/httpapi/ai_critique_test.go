package httpapi_test

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestCritiqueThreadAuthorAndSharedUndo(t *testing.T) {
	f := newFixture(t)
	w := request(t, f.public, "POST", "/api/boards/"+f.board.String()+"/ai-jobs", "owner", `{"kind":"critique","scope":"board"}`)
	if w.Code != 202 {
		t.Fatalf("critique create: %d %s", w.Code, w.Body.String())
	}
	var job apigen.AiJob
	if err := json.Unmarshal(w.Body.Bytes(), &job); err != nil {
		t.Fatal(err)
	}
	threads := make([]uuid.UUID, 0, 2)
	for range 2 {
		w = request(t, f.internal, "POST", "/internal/boards/"+f.board.String()+"/threads", "test-internal-token", `{"object_id":null,"anchor_x":10,"anchor_y":20,"body":"Add a retry boundary."}`)
		if w.Code != 201 {
			t.Fatalf("thread create: %d %s", w.Code, w.Body.String())
		}
		var thread apigen.Thread
		if err := json.Unmarshal(w.Body.Bytes(), &thread); err != nil {
			t.Fatal(err)
		}
		var system bool
		if err := f.pool.QueryRow(t.Context(), "SELECT is_system FROM users WHERE id=$1", thread.CreatedBy).Scan(&system); err != nil {
			t.Fatal(err)
		}
		if !system || len(thread.Comments) != 1 || thread.Comments[0].AuthorId != thread.CreatedBy || thread.Comments[0].Body != "Add a retry boundary." {
			t.Fatalf("thread=%+v", thread)
		}
		if thread.Author.Id != thread.CreatedBy || thread.Author.Name != "Mirro AI" || thread.Author.AvatarUrl != nil {
			t.Fatalf("thread author=%+v", thread.Author)
		}
		if thread.Comments[0].Author != thread.Author {
			t.Fatalf("comment author=%+v, thread author=%+v", thread.Comments[0].Author, thread.Author)
		}
		threads = append(threads, thread.Id)
	}
	w = request(t, f.internal, "DELETE", "/internal/threads/"+threads[0].String(), "test-internal-token", "")
	if w.Code != 204 {
		t.Fatalf("thread delete: %d %s", w.Code, w.Body.String())
	}
	path := "/internal/ai-jobs/" + job.Id.String()
	w = request(t, f.internal, "POST", path+"/start", "test-internal-token", "")
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	body := fmt.Sprintf(`{"result":{},"changeset":{"comment_thread_ids":["%s","%s"]}}`, threads[0], threads[1])
	w = request(t, f.internal, "POST", path+"/complete", "test-internal-token", body)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	w = request(t, f.public, "POST", "/api/ai-jobs/"+job.Id.String()+"/revert", "editor", "")
	if w.Code != 200 {
		t.Fatalf("critique revert: %d %s", w.Code, w.Body.String())
	}
	var result apigen.RevertResult
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	var remaining int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM comment_threads WHERE board_id=$1", f.board).Scan(&remaining); err != nil {
		t.Fatal(err)
	}
	if result.Reverted != 1 || result.SkippedConflicts != 1 || remaining != 0 || f.sync.calls != 0 {
		t.Fatalf("result=%+v threads=%d sync=%d", result, remaining, f.sync.calls)
	}
}

// The worker's generated model rejects null for required arrays, so the check reads the encoded JSON.
func TestInternalThreadEncodesRequiredArrays(t *testing.T) {
	f := newFixture(t)
	w := request(t, f.internal, "POST", "/internal/boards/"+f.board.String()+"/threads", "test-internal-token", `{"object_id":null,"anchor_x":10,"anchor_y":20,"body":"Add a retry boundary."}`)
	if w.Code != 201 {
		t.Fatalf("thread create: %d %s", w.Code, w.Body.String())
	}
	var thread struct {
		Comments []map[string]json.RawMessage `json:"comments"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &thread); err != nil {
		t.Fatal(err)
	}
	if len(thread.Comments) != 1 {
		t.Fatalf("comments=%d body=%s", len(thread.Comments), w.Body.String())
	}
	for _, field := range []string{"reactions", "mentions"} {
		if got := string(thread.Comments[0][field]); got != "[]" {
			t.Fatalf("comment %s=%q, want []", field, got)
		}
	}
}
