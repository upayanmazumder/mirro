package board_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
)

type outboxRow struct {
	Target  string
	Payload []byte
}

func outboxRows(t *testing.T, f *appFixture, target string) []outboxRow {
	t.Helper()
	rows, err := f.pool.Query(t.Context(), "SELECT target, payload FROM outbox WHERE kind = 'publish' AND target = $1 ORDER BY id", target)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var result []outboxRow
	for rows.Next() {
		var row outboxRow
		if err = rows.Scan(&row.Target, &row.Payload); err != nil {
			t.Fatal(err)
		}
		result = append(result, row)
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	return result
}

func clearOutbox(t *testing.T, f *appFixture) {
	t.Helper()
	if _, err := f.pool.Exec(t.Context(), "DELETE FROM outbox"); err != nil {
		t.Fatal(err)
	}
}

func channel(boardID uuid.UUID) string {
	return fmt.Sprintf("mirro:board:%s:events", boardID)
}

func membershipEvent(t *testing.T, row outboxRow) apigen.MembershipChangedEvent {
	t.Helper()
	var event apigen.MembershipChangedEvent
	if err := json.Unmarshal(row.Payload, &event); err != nil {
		t.Fatal(err)
	}
	return event
}

func TestMembershipAndBoardEvents(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	editor := f.user("editor")
	workspace := f.createWorkspace(owner, "Events")
	board1 := f.createBoard(workspace.Id, owner, "One", nil)
	board2 := f.createBoard(workspace.Id, owner, "Two", nil)
	ctx := as(t.Context(), owner)
	clearOutbox(t, f)

	f.addWorkspaceMember(workspace.Id, owner, editor, "editor")
	for _, boardID := range []uuid.UUID{board1.Id, board2.Id} {
		rows := outboxRows(t, f, channel(boardID))
		if len(rows) != 1 {
			t.Fatalf("added member events for %s: %d", boardID, len(rows))
		}
		event := membershipEvent(t, rows[0])
		if event.Type != apigen.MembershipChanged || event.BoardId != boardID || event.UserId != editor {
			t.Fatalf("event=%+v", event)
		}
		if event.Caps == nil || !slices.Equal(*event.Caps, authz.APICapabilities(authz.RoleEditor)) {
			t.Fatalf("caps=%v", event.Caps)
		}
	}
	clearOutbox(t, f)
	roleOwner := apigen.RoleInput{Role: "owner"}
	if _, err := f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: board1.Id, UserId: editor, Body: &roleOwner}); err != nil {
		t.Fatal(err)
	}
	rows := outboxRows(t, f, channel(board1.Id))
	if len(rows) != 1 || !slices.Equal(*membershipEvent(t, rows[0]).Caps, authz.APICapabilities(authz.RoleOwner)) {
		t.Fatalf("override rows=%d", len(rows))
	}
	clearOutbox(t, f)
	if _, err := f.workspace.RemoveWorkspaceMember(ctx, apigen.RemoveWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: editor}); err != nil {
		t.Fatal(err)
	}
	if len(outboxRows(t, f, channel(board1.Id))) != 0 {
		t.Fatal("override board received workspace removal")
	}
	rows = outboxRows(t, f, channel(board2.Id))
	if len(rows) != 1 || membershipEvent(t, rows[0]).Caps != nil {
		t.Fatalf("removal rows=%d", len(rows))
	}
	clearOutbox(t, f)
	if _, err := f.board.RemoveBoardMember(ctx, apigen.RemoveBoardMemberRequestObject{BoardId: board1.Id, UserId: editor}); err != nil {
		t.Fatal(err)
	}
	rows = outboxRows(t, f, channel(board1.Id))
	if len(rows) != 1 || membershipEvent(t, rows[0]).Caps != nil {
		t.Fatalf("board removal rows=%d", len(rows))
	}
	f.addWorkspaceMember(workspace.Id, owner, editor, "viewer")
	clearOutbox(t, f)
	roleEditor := apigen.RoleInput{Role: "editor"}
	if _, err := f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: board1.Id, UserId: editor, Body: &roleEditor}); err != nil {
		t.Fatal(err)
	}
	clearOutbox(t, f)
	if _, err := f.board.RemoveBoardMember(ctx, apigen.RemoveBoardMemberRequestObject{BoardId: board1.Id, UserId: editor}); err != nil {
		t.Fatal(err)
	}
	rows = outboxRows(t, f, channel(board1.Id))
	if len(rows) != 1 || !slices.Equal(*membershipEvent(t, rows[0]).Caps, authz.APICapabilities(authz.RoleViewer)) {
		t.Fatalf("inherited role rows=%d", len(rows))
	}
	clearOutbox(t, f)
	if _, err := f.board.DeleteBoard(ctx, apigen.DeleteBoardRequestObject{BoardId: board2.Id}); err != nil {
		t.Fatal(err)
	}
	rows = outboxRows(t, f, channel(board2.Id))
	if len(rows) != 1 {
		t.Fatalf("delete rows=%d", len(rows))
	}
	var deleted apigen.BoardDeletedEvent
	if err := json.Unmarshal(rows[0].Payload, &deleted); err != nil {
		t.Fatal(err)
	}
	if deleted.Type != apigen.BoardDeleted || deleted.BoardId != board2.Id {
		t.Fatalf("deleted=%+v", deleted)
	}
}
