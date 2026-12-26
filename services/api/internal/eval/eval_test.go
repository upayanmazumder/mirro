package eval_test

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/eval"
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

type fixture struct {
	t       *testing.T
	pool    *pgxpool.Pool
	handler *eval.Handler
}

func newFixture(t *testing.T, enabled bool) *fixture {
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
	service := eval.NewService(pool, ratelimit.New(cache.Client), enabled)
	return &fixture{t: t, pool: pool, handler: eval.NewHandler(service)}
}

func requestCtx(t *testing.T, ip string) context.Context {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, "/api/eval/session", nil)
	request.RemoteAddr = ip + ":1234"
	return auth.WithRequest(t.Context(), request)
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func expectCode(t *testing.T, err error, code string) {
	t.Helper()
	var domain *apperr.Error
	if !errors.As(err, &domain) || domain.Code != code {
		t.Fatalf("want code %q, got %v", code, err)
	}
}

func TestEvalSessionShape(t *testing.T) {
	f := newFixture(t, true)
	response, err := f.handler.CreateEvalSession(requestCtx(t, "203.0.113.10"), apigen.CreateEvalSessionRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	session := apigen.EvalSession(response.(apigen.CreateEvalSession201JSONResponse))
	if session.BoardId == uuid.Nil {
		t.Fatal("missing board id")
	}
	if session.OwnerToken == session.EditorToken || session.OwnerToken == session.CommenterToken || session.OwnerToken == session.ViewerToken {
		t.Fatal("tokens must be distinct")
	}
	var boardName, workspaceName string
	var workspaceID pgtype.UUID
	if err = f.pool.QueryRow(t.Context(), "SELECT b.name, w.name, w.id FROM boards b JOIN workspaces w ON w.id = b.workspace_id WHERE b.id = $1", pgUUID(session.BoardId)).Scan(&boardName, &workspaceName, &workspaceID); err != nil {
		t.Fatal(err)
	}
	if boardName != "Eval board" {
		t.Fatalf("board name=%q", boardName)
	}
	if !strings.HasPrefix(workspaceName, "Eval ") {
		t.Fatalf("workspace name=%q", workspaceName)
	}
	if _, err = time.Parse(time.RFC3339, strings.TrimPrefix(workspaceName, "Eval ")); err != nil {
		t.Fatalf("workspace name=%q: %v", workspaceName, err)
	}
	emailPattern := regexp.MustCompile(`^eval-([a-z]+)-([0-9A-HJKMNP-TV-Z]{26})@eval\.mirro\.local$`)
	var suffix string
	for _, tc := range []struct {
		role, token, name string
	}{
		{"owner", session.OwnerToken, "Eval Owner"},
		{"editor", session.EditorToken, "Eval Editor"},
		{"commenter", session.CommenterToken, "Eval Commenter"},
		{"viewer", session.ViewerToken, "Eval Viewer"},
	} {
		if !strings.HasPrefix(tc.token, "mro_") {
			t.Fatalf("%s token prefix=%q", tc.role, tc.token)
		}
		var userID pgtype.UUID
		var email, name, workspaceRole, boardRole string
		err = f.pool.QueryRow(t.Context(), `SELECT u.id, u.email, u.name, wm.role, bm.role
FROM users u
JOIN board_members bm ON bm.user_id = u.id AND bm.board_id = $1
JOIN workspace_members wm ON wm.user_id = u.id AND wm.workspace_id = $2
WHERE bm.role = $3`, pgUUID(session.BoardId), workspaceID, tc.role).Scan(&userID, &email, &name, &workspaceRole, &boardRole)
		if err != nil {
			t.Fatalf("%s user: %v", tc.role, err)
		}
		match := emailPattern.FindStringSubmatch(email)
		if match == nil || match[1] != tc.role {
			t.Fatalf("%s email=%q", tc.role, email)
		}
		if suffix == "" {
			suffix = match[2]
		} else if match[2] != suffix {
			t.Fatalf("session suffix mismatch: %q vs %q", match[2], suffix)
		}
		if name != tc.name || workspaceRole != tc.role || boardRole != tc.role {
			t.Fatalf("%s name=%q workspace=%q board=%q", tc.role, name, workspaceRole, boardRole)
		}
		var hash []byte
		var expires pgtype.Timestamptz
		if err = f.pool.QueryRow(t.Context(), "SELECT token_hash, expires_at FROM api_tokens WHERE user_id = $1", userID).Scan(&hash, &expires); err != nil {
			t.Fatalf("%s token: %v", tc.role, err)
		}
		sum := sha256.Sum256([]byte(tc.token))
		if string(hash) != string(sum[:]) {
			t.Fatalf("%s token hash mismatch", tc.role)
		}
		remaining := time.Until(expires.Time)
		if remaining < 23*time.Hour || remaining > 25*time.Hour {
			t.Fatalf("%s token expires in %v", tc.role, remaining)
		}
	}
}

func TestEvalSessionDisabled(t *testing.T) {
	f := newFixture(t, false)
	response, err := f.handler.CreateEvalSession(requestCtx(t, "203.0.113.11"), apigen.CreateEvalSessionRequestObject{})
	if response != nil {
		t.Fatalf("response=%v", response)
	}
	expectCode(t, err, "not_found")
}

func TestEvalRateLimit(t *testing.T) {
	f := newFixture(t, true)
	ip := "203.0.113.12"
	for i := range 10 {
		if _, err := f.handler.CreateEvalSession(requestCtx(t, ip), apigen.CreateEvalSessionRequestObject{}); err != nil {
			t.Fatalf("request %d: %v", i+1, err)
		}
	}
	_, err := f.handler.CreateEvalSession(requestCtx(t, ip), apigen.CreateEvalSessionRequestObject{})
	expectCode(t, err, "rate_limited")
	if _, err = f.handler.CreateEvalSession(requestCtx(t, "203.0.113.13"), apigen.CreateEvalSessionRequestObject{}); err != nil {
		t.Fatalf("other address: %v", err)
	}
}

func TestEvalCleanup(t *testing.T) {
	f := newFixture(t, true)
	if _, err := f.handler.CreateEvalSession(requestCtx(t, "203.0.113.30"), apigen.CreateEvalSessionRequestObject{}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE users SET created_at = now() - interval '49 hours' WHERE email LIKE '%@eval.mirro.local'"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE workspaces SET created_at = now() - interval '49 hours' WHERE name LIKE 'Eval %'"); err != nil {
		t.Fatal(err)
	}
	var realUser, realWorkspace, freshEvalUser, freshWorkspace pgtype.UUID
	if err := f.pool.QueryRow(t.Context(), "INSERT INTO users (email, name) VALUES ($1, 'Real') RETURNING id", "real-"+uuid.NewString()+"@example.com").Scan(&realUser); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(t.Context(), "INSERT INTO workspaces (name, created_by, created_at) VALUES ('Eval planning', $1, now() - interval '49 hours') RETURNING id", realUser).Scan(&realWorkspace); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(t.Context(), "INSERT INTO users (email, name) VALUES ($1, 'Fresh eval') RETURNING id", "eval-fresh-"+uuid.NewString()+"@eval.mirro.local").Scan(&freshEvalUser); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(t.Context(), "INSERT INTO workspaces (name, created_by) VALUES ('Eval fresh', $1) RETURNING id", freshEvalUser).Scan(&freshWorkspace); err != nil {
		t.Fatal(err)
	}
	if err := eval.Cleanup(t.Context(), f.pool); err != nil {
		t.Fatal(err)
	}
	for _, check := range []struct {
		name, query string
		args        []any
		want        int
	}{
		{"old eval users", "SELECT count(*) FROM users WHERE email LIKE '%@eval.mirro.local' AND id <> $1", []any{freshEvalUser}, 0},
		{"old eval tokens", "SELECT count(*) FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE u.email LIKE '%@eval.mirro.local'", nil, 0},
		{"old eval workspaces", "SELECT count(*) FROM workspaces WHERE name LIKE 'Eval 2%'", nil, 0},
		{"real workspace named Eval", "SELECT count(*) FROM workspaces WHERE id = $1", []any{realWorkspace}, 1},
		{"fresh eval workspace", "SELECT count(*) FROM workspaces WHERE id = $1", []any{freshWorkspace}, 1},
		{"fresh eval user", "SELECT count(*) FROM users WHERE id = $1", []any{freshEvalUser}, 1},
	} {
		var count int
		if err := f.pool.QueryRow(t.Context(), check.query, check.args...).Scan(&count); err != nil || count != check.want {
			t.Errorf("%s: count=%d want=%d err=%v", check.name, count, check.want, err)
		}
	}
}
