package version_test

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
	"github.com/upayanmazumder/mirro/services/api/internal/version"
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

type saveCall struct {
	boardID, actorID uuid.UUID
	name             string
	kind             syncpb.VersionKind
}

type restoreCall struct {
	boardID, versionID, actorID uuid.UUID
}

type fakeSyncer struct {
	pool        *pgxpool.Pool
	mu          sync.Mutex
	saves       []saveCall
	restores    []restoreCall
	saveErr     error
	restoreErr  error
	objects     []*syncpb.BoardObject
	objectsErr  error
	objectReads int
}

func (f *fakeSyncer) GetVersionObjects(ctx context.Context, boardID, versionID uuid.UUID) ([]*syncpb.BoardObject, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.objectReads++
	if f.objectsErr != nil {
		return nil, f.objectsErr
	}
	var exists bool
	if err := f.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM board_versions WHERE id=$1 AND board_id=$2)", pgUUID(versionID), pgUUID(boardID)).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, apperr.VersionNotFound()
	}
	return f.objects, nil
}

func (f *fakeSyncer) SaveVersion(ctx context.Context, boardID uuid.UUID, name string, kind syncpb.VersionKind, createdBy *uuid.UUID) (uuid.UUID, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.saves = append(f.saves, saveCall{boardID: boardID, actorID: *createdBy, name: name, kind: kind})
	if f.saveErr != nil {
		return uuid.Nil, f.saveErr
	}
	return insertVersion(ctx, f.pool, boardID, name, "manual", createdBy)
}

func (f *fakeSyncer) RestoreVersion(ctx context.Context, boardID, versionID, actorID uuid.UUID) (uuid.UUID, error) {
	f.mu.Lock()
	f.restores = append(f.restores, restoreCall{boardID: boardID, versionID: versionID, actorID: actorID})
	err := f.restoreErr
	f.mu.Unlock()
	if err != nil {
		return uuid.Nil, err
	}
	var exists bool
	if err = f.pool.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM board_versions WHERE id=$1 AND board_id=$2)", pgUUID(versionID), pgUUID(boardID)).Scan(&exists); err != nil {
		return uuid.Nil, err
	}
	if !exists {
		return uuid.Nil, apperr.VersionNotFound()
	}
	user := actorID
	return insertVersion(ctx, f.pool, boardID, "Before restore", "pre_restore", &user)
}

func insertVersion(ctx context.Context, pool *pgxpool.Pool, boardID uuid.UUID, name, kind string, createdBy *uuid.UUID) (uuid.UUID, error) {
	var creator pgtype.UUID
	if createdBy != nil {
		creator = pgUUID(*createdBy)
	}
	var id pgtype.UUID
	err := pool.QueryRow(ctx, "INSERT INTO board_versions (board_id, name, kind, state, object_count, created_by) VALUES ($1,$2,$3,$4,0,$5) RETURNING id", pgUUID(boardID), name, kind, []byte{}, creator).Scan(&id)
	if err != nil {
		return uuid.Nil, err
	}
	return uuid.UUID(id.Bytes), nil
}

func (f *fakeSyncer) restoreCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.restores)
}

func (f *fakeSyncer) saveCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.saves)
}

type appFixture struct {
	t         *testing.T
	pool      *pgxpool.Pool
	syncer    *fakeSyncer
	workspace *workspace.Handler
	board     *board.Handler
	version   *version.Handler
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
	syncer := &fakeSyncer{pool: pool}
	return &appFixture{
		t:         t,
		pool:      pool,
		syncer:    syncer,
		workspace: workspace.NewHandler(workspace.NewService(pool, codec), memberService, authorizer),
		board:     board.NewHandler(board.NewService(pool, codec, nil), memberService, authorizer),
		version:   version.NewHandler(version.NewService(pool, codec, syncer), authorizer),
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

func as(ctx context.Context, userID uuid.UUID) context.Context {
	return auth.WithIdentity(ctx, auth.Identity{UserID: userID})
}

func (f *appFixture) createBoard(owner uuid.UUID, name string) apigen.Board {
	f.t.Helper()
	body := apigen.NameInput{Name: name}
	response, err := f.workspace.CreateWorkspace(as(f.t.Context(), owner), apigen.CreateWorkspaceRequestObject{Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	ws := apigen.Workspace(response.(apigen.CreateWorkspace201JSONResponse))
	boardBody := apigen.CreateBoardInput{Name: name}
	boardResponse, err := f.board.CreateBoard(as(f.t.Context(), owner), apigen.CreateBoardRequestObject{WorkspaceId: ws.Id, Body: &boardBody})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Board(boardResponse.(apigen.CreateBoard201JSONResponse))
}

func (f *appFixture) setBoardMember(boardID, actor, target uuid.UUID, role apigen.Role) {
	f.t.Helper()
	body := apigen.RoleInput{Role: role}
	if _, err := f.board.SetBoardMember(as(f.t.Context(), actor), apigen.SetBoardMemberRequestObject{BoardId: boardID, UserId: target, Body: &body}); err != nil {
		f.t.Fatal(err)
	}
}

func (f *appFixture) saveVersion(boardID, actor uuid.UUID, name string) apigen.Version {
	f.t.Helper()
	body := apigen.SaveVersionInput{Name: name}
	response, err := f.version.SaveVersion(as(f.t.Context(), actor), apigen.SaveVersionRequestObject{BoardId: boardID, Body: &body})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Version(response.(apigen.SaveVersion201JSONResponse))
}

func (f *appFixture) listVersions(boardID, actor uuid.UUID, params apigen.ListVersionsParams) apigen.VersionList {
	f.t.Helper()
	response, err := f.version.ListVersions(as(f.t.Context(), actor), apigen.ListVersionsRequestObject{BoardId: boardID, Params: params})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.VersionList(response.(apigen.ListVersions200JSONResponse))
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
	if !isCode(err, code) {
		t.Fatalf("%s: want code %q, got %v", name, code, err)
	}
}
