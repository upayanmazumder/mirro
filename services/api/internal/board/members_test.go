package board_test

import (
	"testing"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestLastOwnerProtected(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	editor := f.user("editor")
	workspace := f.createWorkspace(owner, "Owners")
	ctx := as(t.Context(), owner)
	_, err := f.workspace.RemoveWorkspaceMember(ctx, apigen.RemoveWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: owner})
	expectCode(t, "remove last owner", err, "last_owner")
	demote := apigen.RoleInput{Role: "editor"}
	_, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: owner, Body: &demote})
	expectCode(t, "demote last owner", err, "last_owner")
	f.addWorkspaceMember(workspace.Id, owner, editor, "editor")
	promote := apigen.RoleInput{Role: "owner"}
	if _, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: editor, Body: &promote}); err != nil {
		t.Fatal(err)
	}
	if _, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: owner, Body: &demote}); err != nil {
		t.Fatal(err)
	}
	if _, err = f.workspace.RemoveWorkspaceMember(as(t.Context(), editor), apigen.RemoveWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: editor}); !isCode(err, "last_owner") {
		t.Fatalf("remove last remaining owner err=%v", err)
	}
}

func TestBoardRolesNeverLowerWorkspaceOwners(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	editor := f.user("editor")
	workspace := f.createWorkspace(owner, "Owner floor")
	f.addWorkspaceMember(workspace.Id, owner, editor, "editor")
	board := f.createBoard(workspace.Id, editor, "Editor board", nil)
	viewer := apigen.RoleInput{Role: "viewer"}
	_, err := f.board.SetBoardMember(as(t.Context(), editor), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: owner, Body: &viewer})
	expectCode(t, "board owner lowers workspace owner", err, "forbidden")
	ownerRole := apigen.RoleInput{Role: "owner"}
	if _, err = f.board.SetBoardMember(as(t.Context(), editor), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: owner, Body: &ownerRole}); err != nil {
		t.Fatal(err)
	}
	spare := f.user("spare")
	f.addWorkspaceMember(workspace.Id, owner, spare, "editor")
	if _, err = f.board.SetBoardMember(as(t.Context(), owner), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: spare, Body: &viewer}); err != nil {
		t.Fatal(err)
	}
	if _, err = f.workspace.SetWorkspaceMember(as(t.Context(), owner), apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: spare, Body: &ownerRole}); err != nil {
		t.Fatal(err)
	}
	var overrides int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM board_members WHERE user_id = $1", spare).Scan(&overrides); err != nil || overrides != 0 {
		t.Fatalf("overrides=%d err=%v", overrides, err)
	}
	if _, err = f.board.SetBoardMember(as(t.Context(), editor), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: spare, Body: &viewer}); !isCode(err, "forbidden") {
		t.Fatalf("lower promoted owner err=%v", err)
	}
}

func TestWorkspaceMemberErrors(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	workspace := f.createWorkspace(owner, "Errors")
	ctx := as(t.Context(), owner)
	missingEmail := apigen.MemberInput{Email: types.Email("missing-" + uuid.NewString() + "@example.com"), Role: "editor"}
	_, err := f.workspace.AddWorkspaceMember(ctx, apigen.AddWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, Body: &missingEmail})
	expectCode(t, "unknown email", err, "user_not_found")
	member := f.user("member")
	body := apigen.MemberInput{Email: types.Email(f.emailOf(member)), Role: "editor"}
	if _, err = f.workspace.AddWorkspaceMember(ctx, apigen.AddWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, Body: &body}); err != nil {
		t.Fatal(err)
	}
	_, err = f.workspace.AddWorkspaceMember(ctx, apigen.AddWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, Body: &body})
	expectCode(t, "duplicate member", err, "member_exists")
	roleBody := apigen.RoleInput{Role: "viewer"}
	unknown := uuid.New()
	_, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: unknown, Body: &roleBody})
	expectCode(t, "set missing member", err, "member_not_found")
	_, err = f.workspace.RemoveWorkspaceMember(ctx, apigen.RemoveWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: unknown})
	expectCode(t, "remove missing member", err, "member_not_found")
	invalid := apigen.RoleInput{Role: "invalid"}
	_, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: workspace.Id, UserId: member, Body: &invalid})
	expectCode(t, "invalid role", err, "validation_error")
}

func TestBoardMemberErrors(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	workspace := f.createWorkspace(owner, "Board errors")
	board := f.createBoard(workspace.Id, owner, "Board", nil)
	ctx := as(t.Context(), owner)
	roleBody := apigen.RoleInput{Role: "viewer"}
	missing := uuid.New()
	_, err := f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: missing, Body: &roleBody})
	expectCode(t, "set missing user", err, "user_not_found")
	spare := f.user("spare")
	_, err = f.board.RemoveBoardMember(ctx, apigen.RemoveBoardMemberRequestObject{BoardId: board.Id, UserId: spare})
	expectCode(t, "remove missing board member", err, "member_not_found")
	if _, err = f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: spare, Body: &roleBody}); err != nil {
		t.Fatal(err)
	}
	_, err = f.board.RemoveBoardMember(ctx, apigen.RemoveBoardMemberRequestObject{BoardId: board.Id, UserId: spare})
	expectCode(t, "remove board member", err, "")
}
