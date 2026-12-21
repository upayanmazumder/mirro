package sharelink_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/member"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/sharelink"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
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

type appFixture struct {
	t         *testing.T
	pool      *pgxpool.Pool
	workspace *workspace.Handler
	board     *board.Handler
	sharelink *sharelink.Handler
	authz     *authz.Authorizer
}

func newApp(t *testing.T) *appFixture {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	codec := pagination.NewCodec("test-cursor-key")
	authorizer := authz.New(pool)
	memberService := member.NewService(pool, codec)
	return &appFixture{
		t:         t,
		pool:      pool,
		workspace: workspace.NewHandler(workspace.NewService(pool, codec), memberService, authorizer),
		board:     board.NewHandler(board.NewService(pool, codec, nil), memberService, authorizer),
		sharelink: sharelink.NewHandler(sharelink.NewService(pool, codec), authorizer),
		authz:     authorizer,
	}
}

func (f *appFixture) user(label string) uuid.UUID {
	f.t.Helper()
	email := fmt.Sprintf("%s-%s@example.com", label, uuid.NewString())
	var id pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id", email, label).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(id.Bytes)
}

func (f *appFixture) emailOf(userID uuid.UUID) string {
	f.t.Helper()
	var email string
	if err := f.pool.QueryRow(f.t.Context(), "SELECT email FROM users WHERE id = $1", pgUUID(userID)).Scan(&email); err != nil {
		f.t.Fatal(err)
	}
	return email
}

func as(ctx context.Context, userID uuid.UUID) context.Context {
	return auth.WithIdentity(ctx, auth.Identity{UserID: userID})
}

func (f *appFixture) createWorkspace(owner uuid.UUID, name string) apigen.Workspace {
	f.t.Helper()
	body := apigen.NameInput{Name: name}
	response, err := f.workspace.CreateWorkspace(as(f.t.Context(), owner), apigen.CreateWorkspaceRequestObject{Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Workspace(response.(apigen.CreateWorkspace201JSONResponse))
}

func (f *appFixture) addWorkspaceMember(workspaceID, actor, target uuid.UUID, role apigen.Role) {
	f.t.Helper()
	body := apigen.MemberInput{Email: types.Email(f.emailOf(target)), Role: role}
	if _, err := f.workspace.AddWorkspaceMember(as(f.t.Context(), actor), apigen.AddWorkspaceMemberRequestObject{WorkspaceId: workspaceID, Body: &body}); err != nil {
		f.t.Fatal(err)
	}
}

func (f *appFixture) createBoard(workspaceID, actor uuid.UUID, name string) apigen.Board {
	f.t.Helper()
	body := apigen.CreateBoardInput{Name: name}
	response, err := f.board.CreateBoard(as(f.t.Context(), actor), apigen.CreateBoardRequestObject{WorkspaceId: workspaceID, Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Board(response.(apigen.CreateBoard201JSONResponse))
}

func (f *appFixture) setBoardMember(boardID, actor, target uuid.UUID, role apigen.Role) {
	f.t.Helper()
	body := apigen.RoleInput{Role: role}
	if _, err := f.board.SetBoardMember(as(f.t.Context(), actor), apigen.SetBoardMemberRequestObject{BoardId: boardID, UserId: target, Body: &body}); err != nil {
		f.t.Fatal(err)
	}
}

func (f *appFixture) createLink(boardID, actor uuid.UUID, role apigen.Role, expiresAt *time.Time) apigen.CreatedShareLink {
	f.t.Helper()
	body := apigen.ShareLinkInput{Role: role, ExpiresAt: expiresAt}
	response, err := f.sharelink.CreateShareLink(as(f.t.Context(), actor), apigen.CreateShareLinkRequestObject{BoardId: boardID, Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.CreatedShareLink(response.(apigen.CreateShareLink201JSONResponse))
}

type outboxRow struct {
	Target  string
	Payload []byte
}

func (f *appFixture) boardEvents(boardID uuid.UUID) []outboxRow {
	f.t.Helper()
	target := fmt.Sprintf("mirro:board:%s:events", boardID)
	rows, err := f.pool.Query(f.t.Context(), "SELECT target, payload FROM outbox WHERE kind = 'publish' AND target = $1 ORDER BY id", target)
	if err != nil {
		f.t.Fatal(err)
	}
	defer rows.Close()
	var result []outboxRow
	for rows.Next() {
		var row outboxRow
		if err = rows.Scan(&row.Target, &row.Payload); err != nil {
			f.t.Fatal(err)
		}
		result = append(result, row)
	}
	if err = rows.Err(); err != nil {
		f.t.Fatal(err)
	}
	return result
}

func (f *appFixture) clearOutbox() {
	f.t.Helper()
	if _, err := f.pool.Exec(f.t.Context(), "DELETE FROM outbox"); err != nil {
		f.t.Fatal(err)
	}
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func isCode(err error, code string) bool {
	if err == nil {
		return false
	}
	var domain *apperr.Error
	return errors.As(err, &domain) && domain.Code == code
}

func expectCode(t *testing.T, name string, err error, code string) {
	t.Helper()
	if code == "" {
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", name, err)
		}
		return
	}
	if !isCode(err, code) {
		t.Fatalf("%s: want code %q, got %v", name, code, err)
	}
}
