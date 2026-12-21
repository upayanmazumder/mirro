package board_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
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
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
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

type applyCall struct {
	boardID, actorID uuid.UUID
	origin           string
	mutations        []*syncpb.Mutation
}

type fakeApplier struct {
	mu    sync.Mutex
	calls []applyCall
	err   error
}

func (f *fakeApplier) ApplyMutations(_ context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, applyCall{boardID: boardID, actorID: actorID, origin: origin, mutations: mutations})
	if f.err != nil {
		return nil, "", f.err
	}
	ids := make([]string, len(mutations))
	return ids, "", nil
}

func (f *fakeApplier) GetObjects(_ context.Context, boardID uuid.UUID) ([]*syncpb.BoardObject, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var objects []*syncpb.BoardObject
	for _, call := range f.calls {
		if call.boardID == boardID {
			for _, mutation := range call.mutations {
				objects = append(objects, mutation.GetCreate())
			}
		}
	}
	return objects, nil
}

func (f *fakeApplier) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.calls)
}

type appFixture struct {
	t         *testing.T
	pool      *pgxpool.Pool
	applier   *fakeApplier
	workspace *workspace.Handler
	board     *board.Handler
	members   *member.Service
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
	applier := &fakeApplier{}
	fixture := &appFixture{
		t:         t,
		pool:      pool,
		applier:   applier,
		workspace: workspace.NewHandler(workspace.NewService(pool, codec), memberService, authorizer),
		board:     board.NewHandler(board.NewService(pool, codec, applier), memberService, authorizer),
		members:   memberService,
	}
	return fixture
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

func (f *appFixture) addWorkspaceMember(workspaceID, actor, target uuid.UUID, role apigen.Role) apigen.Member {
	f.t.Helper()
	body := apigen.MemberInput{Email: types.Email(f.emailOf(target)), Role: role}
	response, err := f.workspace.AddWorkspaceMember(as(f.t.Context(), actor), apigen.AddWorkspaceMemberRequestObject{WorkspaceId: workspaceID, Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Member(response.(apigen.AddWorkspaceMember201JSONResponse))
}

func (f *appFixture) createBoard(workspaceID, actor uuid.UUID, name string, template *apigen.CreateBoardInputTemplate) apigen.Board {
	f.t.Helper()
	body := apigen.CreateBoardInput{Name: name, Template: template}
	response, err := f.board.CreateBoard(as(f.t.Context(), actor), apigen.CreateBoardRequestObject{WorkspaceId: workspaceID, Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Board(response.(apigen.CreateBoard201JSONResponse))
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
