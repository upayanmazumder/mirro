package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/aijob"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/comment"
	"github.com/upayanmazumder/mirro/services/api/internal/httpapi"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
)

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

type resolver struct {
	httpapi.Auth
	users map[string]uuid.UUID
}

func (r resolver) Resolve(_ context.Context, token string) (auth.Identity, error) {
	id, ok := r.users[strings.TrimPrefix(token, "Bearer ")]
	if !ok {
		return auth.Identity{}, apperr.Unauthenticated()
	}
	return auth.Identity{UserID: id}, nil
}

type reverter struct {
	board             uuid.UUID
	changeset, origin string
	calls             int
}

func (r *reverter) RevertChangeset(_ context.Context, board uuid.UUID, changeset, origin string) (int, int, error) {
	r.board, r.changeset, r.origin = board, changeset, origin
	r.calls++
	return 2, 1, nil
}

type fixture struct {
	pool             *pgxpool.Pool
	public, internal http.Handler
	board            uuid.UUID
	sync             *reverter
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
	users := map[string]uuid.UUID{}
	for _, role := range []string{"owner", "editor", "commenter", "viewer", "outsider"} {
		id := uuid.New()
		users[role] = id
		if _, err = pool.Exec(t.Context(), "INSERT INTO users(id,email,name) VALUES($1,$2::text,$2::text)", id, role+"@test.local"); err != nil {
			t.Fatal(err)
		}
	}
	workspace, board := uuid.New(), uuid.New()
	if _, err = pool.Exec(t.Context(), "INSERT INTO workspaces(id,name,created_by) VALUES($1,'AI workspace',$2)", workspace, users["owner"]); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(t.Context(), "INSERT INTO boards(id,workspace_id,name,created_by) VALUES($1,$2,'AI board',$3)", board, workspace, users["owner"]); err != nil {
		t.Fatal(err)
	}
	for _, role := range []string{"owner", "editor", "commenter", "viewer"} {
		if _, err = pool.Exec(t.Context(), "INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,$3)", board, users[role], role); err != nil {
			t.Fatal(err)
		}
	}
	sync := &reverter{}
	codec := pagination.NewCodec("test-cursor")
	threads := comment.NewService(pool, codec)
	service := aijob.NewService(pool, codec, ratelimit.New(cache.Client), sync, threads)
	logger := slog.New(slog.DiscardHandler)
	handler, err := httpapi.New(config.Config{}, httpapi.Dependencies{Auth: resolver{users: users}, AIJob: aijob.NewHandler(service, authz.New(pool)), Database: pool}, logger)
	if err != nil {
		t.Fatal(err)
	}
	author, err := service.EnsureAuthor(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	worker := aijob.NewWorkerHandler(service, author)
	internal, err := httpapi.Internal(logger, "test-internal-token", httpapi.InternalDependencies{AIWorker: worker, Threads: worker})
	if err != nil {
		t.Fatal(err)
	}
	return &fixture{pool: pool, public: handler, internal: internal, board: board, sync: sync}
}

func request(t *testing.T, handler http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-Mirro-Internal-Token", token)
	}
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	return w
}

func (f *fixture) create(t *testing.T, role string) apigen.AiJob {
	t.Helper()
	w := request(t, f.public, "POST", "/api/boards/"+f.board.String()+"/ai-jobs", role, `{"kind":"summary","scope":"board"}`)
	if w.Code != 202 {
		t.Fatalf("create: %d %s", w.Code, w.Body.String())
	}
	var job apigen.AiJob
	if err := json.Unmarshal(w.Body.Bytes(), &job); err != nil {
		t.Fatal(err)
	}
	return job
}

func TestAIAuthorIsTheSystemUser(t *testing.T) {
	f := newFixture(t)
	w := request(t, f.internal, "GET", "/internal/ai-author", "test-internal-token", "")
	if w.Code != 200 {
		t.Fatalf("ai author: %d %s", w.Code, w.Body.String())
	}
	var body struct {
		ID uuid.UUID `json:"id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	var isSystem bool
	if err := f.pool.QueryRow(t.Context(), "SELECT is_system FROM users WHERE id=$1", body.ID).Scan(&isSystem); err != nil || !isSystem {
		t.Fatalf("author %s is not the system user: %v", body.ID, err)
	}
}

func TestAIJobRateLimit(t *testing.T) {
	f := newFixture(t)
	for i := range 10 {
		role := "owner"
		if i%2 == 1 {
			role = "editor"
		}
		f.create(t, role)
	}
	w := request(t, f.public, "POST", "/api/boards/"+f.board.String()+"/ai-jobs", "editor", `{"kind":"summary","scope":"board"}`)
	if w.Code != 429 {
		t.Fatalf("rate limit: %d %s", w.Code, w.Body.String())
	}
	var count int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM ai_jobs").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 10 {
		t.Fatalf("jobs=%d", count)
	}
}

func TestAIJobActiveLimitSpansBoards(t *testing.T) {
	f := newFixture(t)
	var workspace, editor uuid.UUID
	if err := f.pool.QueryRow(t.Context(), "SELECT b.workspace_id, u.id FROM boards b, users u WHERE b.id=$1 AND u.email='editor@test.local'", f.board).Scan(&workspace, &editor); err != nil {
		t.Fatal(err)
	}
	boards := make([]uuid.UUID, 3)
	for i := range boards {
		boards[i] = uuid.New()
		if _, err := f.pool.Exec(t.Context(), "INSERT INTO boards(id,workspace_id,name,created_by) VALUES($1,$2,'Extra',$3)", boards[i], workspace, editor); err != nil {
			t.Fatal(err)
		}
		if _, err := f.pool.Exec(t.Context(), "INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,'editor')", boards[i], editor); err != nil {
			t.Fatal(err)
		}
	}
	create := func(board uuid.UUID) int {
		return request(t, f.public, "POST", "/api/boards/"+board.String()+"/ai-jobs", "editor", `{"kind":"summary","scope":"board"}`).Code
	}
	for i := range 10 {
		if code := create(boards[i%2]); code != 202 {
			t.Fatalf("job %d: %d", i, code)
		}
	}
	if code := create(boards[2]); code != 429 {
		t.Fatalf("job over the active limit: %d", code)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE ai_jobs SET status='succeeded' WHERE requested_by=$1", editor); err != nil {
		t.Fatal(err)
	}
	if code := create(boards[2]); code != 202 {
		t.Fatalf("job after others finished: %d", code)
	}
}

func TestAIJobLifecycle(t *testing.T) {
	f := newFixture(t)
	job := f.create(t, "owner")
	prefix := "/internal/ai-jobs/" + job.Id.String()
	for _, step := range []struct{ suffix, body string }{{"start", ""}, {"progress", `{"progress":40,"stage":"Thinking"}`}, {"progress", `{"progress":90,"stage":"Applying"}`}, {"complete", `{"result":{"summary":"Done"},"changeset":{"created":["note"],"updated":[],"deleted":[]}}`}} {
		w := request(t, f.internal, "POST", prefix+"/"+step.suffix, "test-internal-token", step.body)
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", step.suffix, w.Code, w.Body.String())
		}
	}
	w := request(t, f.public, "POST", "/api/ai-jobs/"+job.Id.String()+"/revert", "editor", "")
	if w.Code != 200 {
		t.Fatalf("revert: %d %s", w.Code, w.Body.String())
	}
	if f.sync.board != f.board || !strings.Contains(f.sync.changeset, `"note"`) || f.sync.origin != "ai-revert:"+job.Id.String() {
		t.Fatalf("wrong revert: %+v", f.sync)
	}
	var result apigen.RevertResult
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Reverted != 2 || result.SkippedConflicts != 1 {
		t.Fatalf("result=%+v", result)
	}
	w = request(t, f.public, "POST", "/api/ai-jobs/"+job.Id.String()+"/revert", "owner", "")
	if w.Code != 409 || f.sync.calls != 1 {
		t.Fatalf("repeated revert: %d calls=%d", w.Code, f.sync.calls)
	}
	w = request(t, f.public, "GET", "/api/ai-jobs/"+job.Id.String(), "viewer", "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"reverted"`) {
		t.Fatalf("get: %d %s", w.Code, w.Body.String())
	}
	var queued, events int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FILTER(WHERE kind='xadd' AND target='mirro:ai-jobs'),count(*) FILTER(WHERE kind='publish') FROM outbox").Scan(&queued, &events); err != nil {
		t.Fatal(err)
	}
	if queued != 1 || events != 6 {
		t.Fatalf("queued=%d events=%d", queued, events)
	}
}

func TestAIJobAuthorizationAndCancel(t *testing.T) {
	f := newFixture(t)
	path := "/api/boards/" + f.board.String() + "/ai-jobs"
	for _, tc := range []struct {
		role   string
		status int
	}{{"", 401}, {"viewer", 403}, {"commenter", 403}, {"outsider", 404}} {
		w := request(t, f.public, "POST", path, tc.role, `{"kind":"summary","scope":"board"}`)
		if w.Code != tc.status {
			t.Fatalf("%s create: %d %s", tc.role, w.Code, w.Body.String())
		}
	}
	job := f.create(t, "owner")
	jobPath := "/api/ai-jobs/" + job.Id.String()
	for _, suffix := range []string{"", "/cancel", "/revert"} {
		method := "POST"
		if suffix == "" {
			method = "GET"
		}
		w := request(t, f.public, method, jobPath+suffix, "outsider", "")
		if w.Code != 404 {
			t.Fatalf("outsider %s: %d", suffix, w.Code)
		}
	}
	w := request(t, f.public, "POST", jobPath+"/cancel", "editor", "")
	if w.Code != 200 {
		t.Fatalf("cancel: %d %s", w.Code, w.Body.String())
	}
	w = request(t, f.internal, "POST", "/internal/ai-jobs/"+job.Id.String()+"/start", "test-internal-token", "")
	if w.Code != 409 {
		t.Fatalf("start canceled: %d", w.Code)
	}
	w = request(t, f.internal, "POST", "/internal/ai-jobs/"+job.Id.String()+"/start", "wrong", "")
	if w.Code != 401 {
		t.Fatalf("internal auth: %d", w.Code)
	}
}

func TestAIJobPagination(t *testing.T) {
	f := newFixture(t)
	for range 3 {
		f.create(t, "owner")
	}
	path := "/api/boards/" + f.board.String() + "/ai-jobs?limit=2"
	w := request(t, f.public, "GET", path, "viewer", "")
	if w.Code != 200 {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}
	var first apigen.AiJobList
	if err := json.Unmarshal(w.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if len(first.Items) != 2 || first.NextCursor == nil {
		t.Fatalf("first=%+v", first)
	}
	w = request(t, f.public, "GET", path+"&cursor="+*first.NextCursor, "viewer", "")
	var last apigen.AiJobList
	if err := json.Unmarshal(w.Body.Bytes(), &last); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || len(last.Items) != 1 || last.NextCursor != nil || last.Items[0].Id == first.Items[0].Id || last.Items[0].Id == first.Items[1].Id {
		t.Fatalf("last=%+v status=%d", last, w.Code)
	}
}
