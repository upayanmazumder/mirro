package board_test

import (
	"testing"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type roleScenario struct {
	actor          uuid.UUID
	role           apigen.Role
	member         bool
	owner          bool
	canCreateBoard bool
	workspaceID    uuid.UUID
	boardID        uuid.UUID
	spareID        uuid.UUID
}

func setupRoleScenario(t *testing.T, roleName string) (*appFixture, roleScenario) {
	t.Helper()
	f := newApp(t)
	owner := f.user("owner")
	editor := f.user("editor")
	commenter := f.user("commenter")
	viewer := f.user("viewer")
	outsider := f.user("outsider")
	spare := f.user("spare")
	workspace := f.createWorkspace(owner, "Matrix")
	f.addWorkspaceMember(workspace.Id, owner, editor, "editor")
	f.addWorkspaceMember(workspace.Id, owner, commenter, "commenter")
	f.addWorkspaceMember(workspace.Id, owner, viewer, "viewer")
	board := f.createBoard(workspace.Id, owner, "Matrix board", nil)
	scenario := roleScenario{owner: roleName == "owner", member: roleName != "outsider", workspaceID: workspace.Id, boardID: board.Id, spareID: spare}
	scenario.canCreateBoard = scenario.owner || roleName == "editor"
	switch roleName {
	case "owner":
		scenario.actor, scenario.role = owner, "owner"
	case "editor":
		scenario.actor, scenario.role = editor, "editor"
	case "commenter":
		scenario.actor, scenario.role = commenter, "commenter"
	case "viewer":
		scenario.actor, scenario.role = viewer, "viewer"
	default:
		scenario.actor, scenario.role = outsider, ""
	}
	return f, scenario
}

func TestRoleMatrixAcrossRoutes(t *testing.T) {
	for _, roleName := range []string{"owner", "editor", "commenter", "viewer", "outsider"} {
		t.Run(roleName, func(t *testing.T) {
			f, scenario := setupRoleScenario(t, roleName)
			checkWorkspaceRoutes(t, f, scenario)
			checkBoardRoutes(t, f, scenario)
		})
	}
}

func expectedCode(allowed bool, deniedCode, missingCode string, member bool) string {
	if allowed {
		return ""
	}
	if !member {
		return missingCode
	}
	return deniedCode
}

func checkWorkspaceRoutes(t *testing.T, f *appFixture, scenario roleScenario) {
	t.Helper()
	ctx := as(t.Context(), scenario.actor)
	_, err := f.workspace.GetWorkspace(ctx, apigen.GetWorkspaceRequestObject{WorkspaceId: scenario.workspaceID})
	expectCode(t, "get workspace", err, expectedCode(scenario.member, "", "workspace_not_found", scenario.member))
	response, err := f.workspace.GetWorkspace(ctx, apigen.GetWorkspaceRequestObject{WorkspaceId: scenario.workspaceID})
	if err == nil {
		got := response.(apigen.GetWorkspace200JSONResponse)
		if got.Role != scenario.role || len(got.Capabilities) == 0 {
			t.Fatalf("get workspace role=%s capabilities=%v", got.Role, got.Capabilities)
		}
	}
	name := apigen.WorkspacePatch{Name: new("Renamed")}
	_, err = f.workspace.UpdateWorkspace(ctx, apigen.UpdateWorkspaceRequestObject{WorkspaceId: scenario.workspaceID, Body: &name})
	expectCode(t, "update workspace", err, expectedCode(scenario.owner, "forbidden", "workspace_not_found", scenario.member))
	_, err = f.workspace.ListWorkspaceMembers(ctx, apigen.ListWorkspaceMembersRequestObject{WorkspaceId: scenario.workspaceID})
	expectCode(t, "list workspace members", err, expectedCode(scenario.member, "", "workspace_not_found", scenario.member))
	_, err = f.board.ListBoards(ctx, apigen.ListBoardsRequestObject{WorkspaceId: scenario.workspaceID})
	expectCode(t, "list boards", err, expectedCode(scenario.member, "", "workspace_not_found", scenario.member))
	boardBody := apigen.CreateBoardInput{Name: "Created board"}
	_, err = f.board.CreateBoard(ctx, apigen.CreateBoardRequestObject{WorkspaceId: scenario.workspaceID, Body: &boardBody})
	expectCode(t, "create board", err, expectedCode(scenario.canCreateBoard, "forbidden", "workspace_not_found", scenario.member))
	memberBody := apigen.MemberInput{Email: types.Email(f.emailOf(scenario.spareID)), Role: "editor"}
	_, err = f.workspace.AddWorkspaceMember(ctx, apigen.AddWorkspaceMemberRequestObject{WorkspaceId: scenario.workspaceID, Body: &memberBody})
	expectCode(t, "add workspace member", err, expectedCode(scenario.owner, "forbidden", "workspace_not_found", scenario.member))
	roleBody := apigen.RoleInput{Role: "viewer"}
	_, err = f.workspace.SetWorkspaceMember(ctx, apigen.SetWorkspaceMemberRequestObject{WorkspaceId: scenario.workspaceID, UserId: scenario.spareID, Body: &roleBody})
	expectCode(t, "set workspace member", err, expectedCode(scenario.owner, "forbidden", "workspace_not_found", scenario.member))
	_, err = f.workspace.RemoveWorkspaceMember(ctx, apigen.RemoveWorkspaceMemberRequestObject{WorkspaceId: scenario.workspaceID, UserId: scenario.spareID})
	expectCode(t, "remove workspace member", err, expectedCode(scenario.owner, "forbidden", "workspace_not_found", scenario.member))
}

func checkBoardRoutes(t *testing.T, f *appFixture, scenario roleScenario) {
	t.Helper()
	ctx := as(t.Context(), scenario.actor)
	response, err := f.board.GetBoard(ctx, apigen.GetBoardRequestObject{BoardId: scenario.boardID})
	expectCode(t, "get board", err, expectedCode(scenario.member, "", "board_not_found", scenario.member))
	if err == nil {
		got := response.(apigen.GetBoard200JSONResponse)
		wantRole := scenario.role
		if got.Role != wantRole {
			t.Fatalf("get board role=%s want=%s", got.Role, wantRole)
		}
	}
	rename := apigen.NameInput{Name: "Renamed board"}
	_, err = f.board.UpdateBoard(ctx, apigen.UpdateBoardRequestObject{BoardId: scenario.boardID, Body: &rename})
	expectCode(t, "update board", err, expectedCode(scenario.owner, "forbidden", "board_not_found", scenario.member))
	_, err = f.board.ListBoardMembers(ctx, apigen.ListBoardMembersRequestObject{BoardId: scenario.boardID})
	expectCode(t, "list board members", err, expectedCode(scenario.member, "", "board_not_found", scenario.member))
	roleBody := apigen.RoleInput{Role: "editor"}
	_, err = f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: scenario.boardID, UserId: scenario.spareID, Body: &roleBody})
	expectCode(t, "set board member", err, expectedCode(scenario.owner, "forbidden", "board_not_found", scenario.member))
	_, err = f.board.RemoveBoardMember(ctx, apigen.RemoveBoardMemberRequestObject{BoardId: scenario.boardID, UserId: scenario.spareID})
	expectCode(t, "remove board member", err, expectedCode(scenario.owner, "forbidden", "board_not_found", scenario.member))
	_, err = f.board.DeleteBoard(ctx, apigen.DeleteBoardRequestObject{BoardId: scenario.boardID})
	expectCode(t, "delete board", err, expectedCode(scenario.owner, "forbidden", "board_not_found", scenario.member))
}
