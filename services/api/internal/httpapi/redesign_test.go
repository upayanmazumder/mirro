package httpapi_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/comment"
	"github.com/upayanmazumder/mirro/services/api/internal/httpapi"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
)

type redesignFixture struct {
	*fixture
	workspace uuid.UUID
	users     map[string]uuid.UUID
}

func newRedesignFixture(t *testing.T) *redesignFixture {
	t.Helper()
	f := newFixture(t)
	users := make(map[string]uuid.UUID)
	rows, err := f.pool.Query(t.Context(), "SELECT id, email FROM users")
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id uuid.UUID
		var email string
		if err = rows.Scan(&id, &email); err != nil {
			t.Fatal(err)
		}
		users[strings.TrimSuffix(email, "@test.local")] = id
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	var workspaceID uuid.UUID
	if err = f.pool.QueryRow(t.Context(), "SELECT workspace_id FROM boards WHERE id = $1", f.board).Scan(&workspaceID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.pool.Exec(t.Context(), "INSERT INTO workspace_members (workspace_id, user_id, role) SELECT $1, user_id, role FROM board_members WHERE board_id = $2", workspaceID, f.board); err != nil {
		t.Fatal(err)
	}
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	authService, err := auth.NewService(config.Config{AccessTokenKey: key}, auth.NewStore(f.pool), nil)
	if err != nil {
		t.Fatal(err)
	}
	codec := pagination.NewCodec("redesign-test-cursor")
	authorizer := authz.New(f.pool)
	f.public, err = httpapi.New(config.Config{AllowedOrigins: []string{"https://mirro.example"}}, httpapi.Dependencies{
		Auth:         resolver{Auth: auth.NewHandler(authService, nil, slog.New(slog.DiscardHandler)), users: users},
		Workspace:    workspace.NewHandler(workspace.NewService(f.pool, codec), nil, authorizer),
		Board:        board.NewHandler(board.NewService(f.pool, codec, nil), nil, authorizer),
		Comment:      comment.NewHandler(comment.NewService(f.pool, codec), authorizer),
		Notification: notification.NewHandler(notification.NewService(f.pool, codec)),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	return &redesignFixture{fixture: f, workspace: workspaceID, users: users}
}

func previewRequest(t *testing.T, handler http.Handler, boardID uuid.UUID, role, contentType, body string, chunked bool) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPut, "/api/boards/"+boardID.String()+"/preview", strings.NewReader(body))
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Authorization", "Bearer "+role)
	if chunked {
		req.ContentLength = -1
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, req)
	return response
}

func requireStatus(t *testing.T, response *httptest.ResponseRecorder, status int) {
	t.Helper()
	if response.Code != status {
		t.Fatalf("status=%d want=%d body=%s", response.Code, status, response.Body.String())
	}
}
