package board_test

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
)

func TestListBoardsPagination(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	ws := f.createWorkspace(owner, "Pagination")
	for _, name := range []string{"delta", "alpha", "echo", "bravo", "charlie"} {
		f.createBoard(ws.Id, owner, name, nil)
	}
	ctx := as(t.Context(), owner)
	sortName := apigen.ListBoardsParamsSort("name")
	limit := 2
	params := apigen.ListBoardsParams{Limit: &limit, Sort: &sortName}
	var names []string
	var firstCursor string
	for {
		response, err := f.board.ListBoards(ctx, apigen.ListBoardsRequestObject{WorkspaceId: ws.Id, Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := response.(apigen.ListBoards200JSONResponse)
		for _, item := range page.Items {
			names = append(names, item.Name)
		}
		if page.NextCursor == nil {
			break
		}
		if firstCursor == "" {
			firstCursor = *page.NextCursor
		}
		params.Cursor = page.NextCursor
	}
	want := []string{"alpha", "bravo", "charlie", "delta", "echo"}
	if !slices.Equal(names, want) {
		t.Fatalf("names=%v want=%v", names, want)
	}
	otherSort := apigen.ListBoardsParamsSort("-updated_at")
	params = apigen.ListBoardsParams{Limit: &limit, Sort: &otherSort, Cursor: &firstCursor}
	_, err := f.board.ListBoards(ctx, apigen.ListBoardsRequestObject{WorkspaceId: ws.Id, Params: params})
	expectCode(t, "cursor sort mismatch", err, "invalid_cursor")
}

func TestCreateBoardFromTemplate(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	ws := f.createWorkspace(owner, "Templates")
	retro := apigen.CreateBoardInputTemplate("retro")
	board := f.createBoard(ws.Id, owner, "Retro board", &retro)
	if board.Template == nil || *board.Template != apigen.BoardTemplateRetro {
		t.Fatalf("template=%v", board.Template)
	}
	if f.applier.count() != 1 {
		t.Fatalf("apply calls=%d", f.applier.count())
	}
	call := f.applier.calls[0]
	if call.origin != "template" || call.boardID != board.Id || call.actorID != owner || len(call.mutations) != 6 {
		t.Fatalf("call=%+v", call)
	}
	first := call.mutations[0].GetCreate()
	if first == nil || first.Id != "retro-frame-0" || first.Type != syncpb.ObjectType_OBJECT_TYPE_FRAME || first.Parent != nil {
		t.Fatalf("first mutation=%+v", first)
	}
	var note *syncpb.BoardObject
	for _, mutation := range call.mutations {
		if created := mutation.GetCreate(); created.Id == "retro-note-0" {
			note = created
		}
	}
	if note == nil || note.Type != syncpb.ObjectType_OBJECT_TYPE_STICKY || note.Parent == nil || *note.Parent != "retro-frame-0" {
		t.Fatalf("note=%+v", note)
	}
	blank := f.createBoard(ws.Id, owner, "Blank board", nil)
	if blank.Template != nil || f.applier.count() != 1 {
		t.Fatalf("blank template=%v calls=%d", blank.Template, f.applier.count())
	}
	bad := apigen.CreateBoardInputTemplate("unknown")
	body := apigen.CreateBoardInput{Name: "Bad", Template: &bad}
	_, err := f.board.CreateBoard(as(t.Context(), owner), apigen.CreateBoardRequestObject{WorkspaceId: ws.Id, Body: &body})
	expectCode(t, "unknown template", err, "validation_error")
	f.applier.err = errors.New("sync unavailable")
	failing := apigen.CreateBoardInputTemplate("retro")
	failBody := apigen.CreateBoardInput{Name: "Failing", Template: &failing}
	_, err = f.board.CreateBoard(as(t.Context(), owner), apigen.CreateBoardRequestObject{WorkspaceId: ws.Id, Body: &failBody})
	if err == nil {
		t.Fatal("template apply failure was ignored")
	}
	var count int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM boards WHERE workspace_id = $1 AND name = 'Failing'", pgUUID(ws.Id)).Scan(&count); err != nil || count != 0 {
		t.Fatalf("failed board count=%d err=%v", count, err)
	}
}

func TestSeedDemoIdempotent(t *testing.T) {
	f := newApp(t)
	password := "demo-password-123"
	if err := workspace.SeedDemo(t.Context(), f.pool, password, f.applier); err != nil {
		t.Fatal(err)
	}
	if err := workspace.SeedDemo(t.Context(), f.pool, password, f.applier); err != nil {
		t.Fatal(err)
	}
	if f.applier.count() != 2 {
		t.Fatalf("demo boards applied %d times", f.applier.count())
	}
	for _, call := range f.applier.calls {
		if call.origin != "template" {
			t.Fatalf("seed origin=%q", call.origin)
		}
		if len(call.mutations) < 10 {
			t.Fatalf("demo is not filled: %d notes", len(call.mutations))
		}
		if call.mutations[0].GetCreate().Text == "Went well" && len(call.mutations) != 15 {
			t.Fatalf("retro has %d objects, want 15", len(call.mutations))
		}
	}
	roles := map[string]string{}
	rows, err := f.pool.Query(t.Context(), `SELECT u.email, wm.role FROM workspace_members wm JOIN users u ON u.id = wm.user_id JOIN workspaces w ON w.id = wm.workspace_id WHERE w.name = 'Mirro demo'`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var email, role string
		if err = rows.Scan(&email, &role); err != nil {
			t.Fatal(err)
		}
		roles[email] = role
	}
	rows.Close()
	wantRoles := map[string]string{"owner@mirro.demo": "owner", "editor@mirro.demo": "editor", "commenter@mirro.demo": "commenter", "viewer@mirro.demo": "viewer"}
	if !reflect.DeepEqual(roles, wantRoles) {
		t.Fatalf("roles=%v", roles)
	}
	var hash string
	if err = f.pool.QueryRow(t.Context(), "SELECT password_hash FROM users WHERE email = 'owner@mirro.demo'").Scan(&hash); err != nil {
		t.Fatal(err)
	}
	if ok, verifyErr := auth.VerifyPassword(password, hash); verifyErr != nil || !ok {
		t.Fatalf("demo password ok=%v err=%v", ok, verifyErr)
	}
	var systemName string
	if err = f.pool.QueryRow(t.Context(), "SELECT name FROM users WHERE is_system = true").Scan(&systemName); err != nil || systemName != "Mirro AI" {
		t.Fatalf("system user=%q err=%v", systemName, err)
	}
	var workspaceCount int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM workspaces WHERE name = 'Mirro demo'").Scan(&workspaceCount); err != nil || workspaceCount != 1 {
		t.Fatalf("workspaces=%d err=%v", workspaceCount, err)
	}
	boardRows, err := f.pool.Query(t.Context(), `SELECT b.name, b.template FROM boards b JOIN workspaces w ON w.id = b.workspace_id WHERE w.name = 'Mirro demo' ORDER BY b.name`)
	if err != nil {
		t.Fatal(err)
	}
	var boards []string
	for boardRows.Next() {
		var name string
		var template pgtype.Text
		if err = boardRows.Scan(&name, &template); err != nil {
			t.Fatal(err)
		}
		value := ""
		if template.Valid {
			value = template.String
		}
		boards = append(boards, name+"|"+value)
	}
	boardRows.Close()
	if !slices.Equal(boards, []string{"Sprint 42 retro|retro", "URL shortener design|"}) {
		t.Fatalf("boards=%v", boards)
	}
	if err = workspace.SeedDemo(t.Context(), f.pool, "", f.applier); err == nil {
		t.Fatal("empty demo password accepted")
	}
}
