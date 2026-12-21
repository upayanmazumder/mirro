package object_test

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
	"github.com/upayanmazumder/mirro/services/api/internal/object"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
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

type fakeSync struct {
	mu        sync.Mutex
	applied   []applyCall
	objects   []*syncpb.BoardObject
	applyErr  error
	getErr    error
	createdID string
	listCalls int
}

func (f *fakeSync) ApplyMutations(_ context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.applied = append(f.applied, applyCall{boardID: boardID, actorID: actorID, origin: origin, mutations: mutations})
	if f.applyErr != nil {
		return nil, "", f.applyErr
	}
	ids := make([]string, len(mutations))
	for i, mutation := range mutations {
		switch operation := mutation.Operation.(type) {
		case *syncpb.Mutation_Create:
			id := f.createdID
			if id == "" {
				id = "created-1"
			}
			ids[i] = id
		case *syncpb.Mutation_Update:
			ids[i] = operation.Update.Id
		case *syncpb.Mutation_Delete:
			ids[i] = operation.Delete.Id
		}
	}
	return ids, "", nil
}

func (f *fakeSync) GetObjects(context.Context, uuid.UUID) ([]*syncpb.BoardObject, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.listCalls++
	if f.getErr != nil {
		return nil, f.getErr
	}
	return f.objects, nil
}

func (f *fakeSync) reset() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.applied = nil
	f.listCalls = 0
}

func (f *fakeSync) lastCall() applyCall {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.applied) == 0 {
		return applyCall{}
	}
	return f.applied[len(f.applied)-1]
}

func (f *fakeSync) applyCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.applied)
}

type fixture struct {
	t       *testing.T
	pool    *pgxpool.Pool
	sync    *fakeSync
	handler *object.Handler
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	fake := &fakeSync{}
	return &fixture{t: t, pool: pool, sync: fake, handler: object.NewHandler(authz.New(pool), fake)}
}

func (f *fixture) user(label string) uuid.UUID {
	f.t.Helper()
	var id pgtype.UUID
	email := fmt.Sprintf("%s-%s@example.com", label, uuid.NewString())
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id", email, label).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(id.Bytes)
}

func (f *fixture) board(owner uuid.UUID) uuid.UUID {
	f.t.Helper()
	var workspaceID, boardID pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO workspaces (name, created_by) VALUES ('Objects', $1) RETURNING id", pgUUID(owner)).Scan(&workspaceID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", workspaceID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO boards (workspace_id, name, created_by) VALUES ($1, 'Objects', $2) RETURNING id", workspaceID, pgUUID(owner)).Scan(&boardID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'owner')", boardID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(boardID.Bytes)
}

func (f *fixture) member(boardID, userID uuid.UUID, role string) {
	f.t.Helper()
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)", pgUUID(boardID), pgUUID(userID), role); err != nil {
		f.t.Fatal(err)
	}
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func as(ctx context.Context, userID uuid.UUID) context.Context {
	return auth.WithIdentity(ctx, auth.Identity{UserID: userID})
}

func expectCode(t *testing.T, name string, err error, code string) {
	t.Helper()
	var domain *apperr.Error
	if code == "" {
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", name, err)
		}
		return
	}
	if !errors.As(err, &domain) || domain.Code != code {
		t.Fatalf("%s: want code %q, got %v", name, code, err)
	}
}

func stickyInput(text string) apigen.CreateObjectInput {
	return apigen.CreateObjectInput{Type: apigen.CreateObjectInputTypeSticky, X: 0, Y: 0, W: 100, H: 80, Text: text}
}

func TestObjectRoleMatrix(t *testing.T) {
	for _, role := range []string{"owner", "editor", "commenter", "viewer", "outsider"} {
		t.Run(role, func(t *testing.T) {
			f := newFixture(t)
			owner := f.user("owner")
			boardID := f.board(owner)
			actor := owner
			if role != "owner" {
				actor = f.user(role)
				if role != "outsider" {
					f.member(boardID, actor, role)
				}
			}
			ctx := as(t.Context(), actor)
			canEdit := role == "owner" || role == "editor"
			member := role != "outsider"

			_, err := f.handler.ListBoardObjects(ctx, apigen.ListBoardObjectsRequestObject{BoardId: boardID})
			expectCode(t, "list", err, map[bool]string{true: "", false: "board_not_found"}[member])

			body := stickyInput("note")
			response, err := f.handler.CreateBoardObject(ctx, apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &body})
			if canEdit {
				if err != nil {
					t.Fatal(err)
				}
				created := response.(apigen.CreateBoardObject201JSONResponse)
				if created.Body.Id != "created-1" {
					t.Fatalf("created=%+v", created)
				}
				wantLocation := fmt.Sprintf("/api/boards/%s/objects/created-1", boardID)
				if created.Headers.Location == nil || *created.Headers.Location != wantLocation {
					t.Fatalf("location=%v", created.Headers.Location)
				}
				call := f.sync.lastCall()
				if call.origin != "api:"+actor.String() || call.actorID != actor || call.boardID != boardID {
					t.Fatalf("call=%+v", call)
				}
			} else {
				expectCode(t, "create", err, map[bool]string{true: "forbidden", false: "board_not_found"}[member])
			}

			f.sync.reset()
			f.sync.objects = []*syncpb.BoardObject{{Id: "obj-1", Type: syncpb.ObjectType_OBJECT_TYPE_STICKY, W: 10, H: 10}}
			patch := apigen.PatchObjectInput{X: new(float32(42))}
			updatedResponse, err := f.handler.UpdateBoardObject(ctx, apigen.UpdateBoardObjectRequestObject{BoardId: boardID, Id: "obj-1", Body: &patch})
			if canEdit {
				if err != nil {
					t.Fatal(err)
				}
				updated := updatedResponse.(apigen.UpdateBoardObject200JSONResponse)
				if updated.Id != "obj-1" {
					t.Fatalf("updated=%+v", updated)
				}
				call := f.sync.lastCall()
				if call.origin != "api:"+actor.String() || call.mutations[0].GetUpdate().Id != "obj-1" {
					t.Fatalf("patch call=%+v", call)
				}
			} else {
				expectCode(t, "patch", err, map[bool]string{true: "forbidden", false: "board_not_found"}[member])
			}

			f.sync.reset()
			_, err = f.handler.DeleteBoardObject(ctx, apigen.DeleteBoardObjectRequestObject{BoardId: boardID, Id: "obj-1"})
			if canEdit {
				if err != nil {
					t.Fatal(err)
				}
				if f.sync.applyCount() != 1 {
					t.Fatalf("delete applies=%d", f.sync.applyCount())
				}
			} else {
				expectCode(t, "delete", err, map[bool]string{true: "forbidden", false: "board_not_found"}[member])
				if f.sync.applyCount() != 0 {
					t.Fatal("denied delete reached sync")
				}
			}
		})
	}
}

func TestBoardFull(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	f.sync.applyErr = apperr.BoardFull()
	body := stickyInput("overflow")
	_, err := f.handler.CreateBoardObject(as(t.Context(), owner), apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &body})
	expectCode(t, "board full", err, "board_full")
}

func TestObjectSyncErrors(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	ctx := as(t.Context(), owner)
	body := stickyInput("note")
	f.sync.applyErr = apperr.ValidationError()
	_, err := f.handler.CreateBoardObject(ctx, apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &body})
	expectCode(t, "invalid create", err, "validation_error")
	f.sync.applyErr = apperr.ObjectNotFound()
	patch := apigen.PatchObjectInput{X: new(float32(1))}
	_, err = f.handler.UpdateBoardObject(ctx, apigen.UpdateBoardObjectRequestObject{BoardId: boardID, Id: "missing", Body: &patch})
	expectCode(t, "missing update", err, "object_not_found")
	_, err = f.handler.DeleteBoardObject(ctx, apigen.DeleteBoardObjectRequestObject{BoardId: boardID, Id: "missing"})
	expectCode(t, "missing delete", err, "object_not_found")
	f.sync.applyErr = nil
	f.sync.getErr = apperr.BoardNotFound()
	_, err = f.handler.ListBoardObjects(ctx, apigen.ListBoardObjectsRequestObject{BoardId: boardID})
	expectCode(t, "missing board list", err, "board_not_found")
}
