package board_test

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestListWorkspacesSortAndCursor(t *testing.T) {
	f := newApp(t)
	owner := f.user("Owner")
	f.createWorkspace(owner, "Beta")
	f.createWorkspace(owner, "Alpha")
	ctx := as(t.Context(), owner)
	limit := 1
	sortName := apigen.ListWorkspacesParamsSort("name")
	params := apigen.ListWorkspacesParams{Limit: &limit, Sort: &sortName}
	var names []string
	var firstCursor string
	for {
		response, err := f.workspace.ListWorkspaces(ctx, apigen.ListWorkspacesRequestObject{Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := response.(apigen.ListWorkspaces200JSONResponse)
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
	if !slices.Equal(names, []string{"Alpha", "Beta"}) {
		t.Fatalf("names=%v", names)
	}
	sortNewest := apigen.ListWorkspacesParamsSort("-created_at")
	params = apigen.ListWorkspacesParams{Limit: &limit, Sort: &sortNewest}
	var newest []string
	for {
		response, err := f.workspace.ListWorkspaces(ctx, apigen.ListWorkspacesRequestObject{Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := response.(apigen.ListWorkspaces200JSONResponse)
		for _, item := range page.Items {
			newest = append(newest, item.Name)
		}
		if page.NextCursor == nil {
			break
		}
		params.Cursor = page.NextCursor
	}
	if len(newest) != 2 {
		t.Fatalf("newest=%v", newest)
	}
	params = apigen.ListWorkspacesParams{Limit: &limit, Sort: &sortNewest, Cursor: &firstCursor}
	_, err := f.workspace.ListWorkspaces(ctx, apigen.ListWorkspacesRequestObject{Params: params})
	expectCode(t, "sort mismatch", err, "invalid_cursor")
	garbage := "not-a-cursor"
	params = apigen.ListWorkspacesParams{Sort: &sortName, Cursor: &garbage}
	_, err = f.workspace.ListWorkspaces(ctx, apigen.ListWorkspacesRequestObject{Params: params})
	expectCode(t, "garbage cursor", err, "invalid_cursor")
	badSort := apigen.ListWorkspacesParamsSort("bogus")
	params = apigen.ListWorkspacesParams{Sort: &badSort}
	_, err = f.workspace.ListWorkspaces(ctx, apigen.ListWorkspacesRequestObject{Params: params})
	expectCode(t, "bad sort", err, "validation_error")
}

func TestListWorkspaceMembers(t *testing.T) {
	f := newApp(t)
	owner := f.user("Owner")
	ws := f.createWorkspace(owner, "Members")
	alice := f.user("Alice")
	bob := f.user("Bob")
	cara := f.user("Cara")
	f.addWorkspaceMember(ws.Id, owner, alice, "editor")
	f.addWorkspaceMember(ws.Id, owner, bob, "commenter")
	f.addWorkspaceMember(ws.Id, owner, cara, "viewer")
	ctx := as(t.Context(), owner)
	sortName := apigen.ListWorkspaceMembersParamsSort("name")
	limit := 2
	names, cursors := workspaceMemberPages(t, f, ctx, ws.Id, apigen.ListWorkspaceMembersParams{Limit: &limit, Sort: &sortName})
	if !slices.Equal(names, []string{"Alice", "Bob", "Cara", "Owner"}) || len(cursors) != 1 {
		t.Fatalf("names=%v cursors=%d", names, len(cursors))
	}
	sortNewest := apigen.ListWorkspaceMembersParamsSort("-created_at")
	newest, newestCursors := workspaceMemberPages(t, f, ctx, ws.Id, apigen.ListWorkspaceMembersParams{Limit: &limit, Sort: &sortNewest})
	if len(newest) != 4 || len(newestCursors) != 1 {
		t.Fatalf("newest=%v cursors=%d", newest, len(newestCursors))
	}
	role := apigen.Viewer
	filtered, _ := workspaceMemberPages(t, f, ctx, ws.Id, apigen.ListWorkspaceMembersParams{Role: &role})
	if !slices.Equal(filtered, []string{"Cara"}) {
		t.Fatalf("role filter=%v", filtered)
	}
	q := "ali"
	searched, _ := workspaceMemberPages(t, f, ctx, ws.Id, apigen.ListWorkspaceMembersParams{Q: &q})
	if !slices.Equal(searched, []string{"Alice"}) {
		t.Fatalf("query filter=%v", searched)
	}
	badSort := apigen.ListWorkspaceMembersParamsSort("bogus")
	_, err := f.workspace.ListWorkspaceMembers(ctx, apigen.ListWorkspaceMembersRequestObject{WorkspaceId: ws.Id, Params: apigen.ListWorkspaceMembersParams{Sort: &badSort}})
	expectCode(t, "bad member sort", err, "validation_error")
	_, err = f.workspace.ListWorkspaceMembers(ctx, apigen.ListWorkspaceMembersRequestObject{WorkspaceId: ws.Id, Params: apigen.ListWorkspaceMembersParams{Sort: &sortNewest, Cursor: &cursors[0]}})
	expectCode(t, "member cursor sort mismatch", err, "invalid_cursor")
	garbage := "garbage"
	_, err = f.workspace.ListWorkspaceMembers(ctx, apigen.ListWorkspaceMembersRequestObject{WorkspaceId: ws.Id, Params: apigen.ListWorkspaceMembersParams{Sort: &sortName, Cursor: &garbage}})
	expectCode(t, "member garbage cursor", err, "invalid_cursor")
}

func workspaceMemberPages(t *testing.T, f *appFixture, ctx context.Context, workspaceID uuid.UUID, params apigen.ListWorkspaceMembersParams) ([]string, []string) {
	t.Helper()
	var names, cursors []string
	for {
		response, err := f.workspace.ListWorkspaceMembers(ctx, apigen.ListWorkspaceMembersRequestObject{WorkspaceId: workspaceID, Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := response.(apigen.ListWorkspaceMembers200JSONResponse)
		for _, item := range page.Items {
			names = append(names, item.User.Name)
		}
		if page.NextCursor == nil {
			break
		}
		cursors = append(cursors, *page.NextCursor)
		params.Cursor = page.NextCursor
	}
	return names, cursors
}

func TestListBoardMembers(t *testing.T) {
	f := newApp(t)
	owner := f.user("Owner")
	ws := f.createWorkspace(owner, "Board members")
	alice := f.user("Alice")
	bob := f.user("Bob")
	cara := f.user("Cara")
	f.addWorkspaceMember(ws.Id, owner, alice, "editor")
	f.addWorkspaceMember(ws.Id, owner, bob, "commenter")
	f.addWorkspaceMember(ws.Id, owner, cara, "viewer")
	board := f.createBoard(ws.Id, owner, "Members board", nil)
	ctx := as(t.Context(), owner)
	limit := 2
	sortName := apigen.ListBoardMembersParamsSort("name")
	names, cursors := boardMemberPages(t, f, ctx, board.Id, apigen.ListBoardMembersParams{Limit: &limit, Sort: &sortName})
	if !slices.Equal(names, []string{"Alice", "Bob", "Cara", "Owner"}) || len(cursors) != 1 {
		t.Fatalf("names=%v cursors=%d", names, len(cursors))
	}
	sortNewest := apigen.ListBoardMembersParamsSort("-created_at")
	newest, newestCursors := boardMemberPages(t, f, ctx, board.Id, apigen.ListBoardMembersParams{Limit: &limit, Sort: &sortNewest})
	if len(newest) != 4 || len(newestCursors) != 1 {
		t.Fatalf("newest=%v cursors=%d", newest, len(newestCursors))
	}
	role := apigen.Editor
	filtered, _ := boardMemberPages(t, f, ctx, board.Id, apigen.ListBoardMembersParams{Role: &role})
	if !slices.Equal(filtered, []string{"Alice"}) {
		t.Fatalf("role filter=%v", filtered)
	}
	q := "car"
	searched, _ := boardMemberPages(t, f, ctx, board.Id, apigen.ListBoardMembersParams{Q: &q})
	if !slices.Equal(searched, []string{"Cara"}) {
		t.Fatalf("query filter=%v", searched)
	}
	roleOwner := apigen.RoleInput{Role: "owner"}
	if _, err := f.board.SetBoardMember(ctx, apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: bob, Body: &roleOwner}); err != nil {
		t.Fatal(err)
	}
	ownerRole := apigen.Owner
	overridden, _ := boardMemberPages(t, f, ctx, board.Id, apigen.ListBoardMembersParams{Role: &ownerRole})
	if !slices.Equal(overridden, []string{"Bob", "Owner"}) {
		t.Fatalf("override filter=%v", overridden)
	}
	badSort := apigen.ListBoardMembersParamsSort("bogus")
	_, err := f.board.ListBoardMembers(ctx, apigen.ListBoardMembersRequestObject{BoardId: board.Id, Params: apigen.ListBoardMembersParams{Sort: &badSort}})
	expectCode(t, "bad board member sort", err, "validation_error")
	_, err = f.board.ListBoardMembers(ctx, apigen.ListBoardMembersRequestObject{BoardId: board.Id, Params: apigen.ListBoardMembersParams{Sort: &sortNewest, Cursor: &cursors[0]}})
	expectCode(t, "board member cursor sort mismatch", err, "invalid_cursor")
	garbage := "garbage"
	_, err = f.board.ListBoardMembers(ctx, apigen.ListBoardMembersRequestObject{BoardId: board.Id, Params: apigen.ListBoardMembersParams{Sort: &sortName, Cursor: &garbage}})
	expectCode(t, "board member garbage cursor", err, "invalid_cursor")
}

func TestBoardMemberEmailsFollowWorkspaceRole(t *testing.T) {
	f := newApp(t)
	owner := f.user("Owner")
	viewer := f.user("Viewer")
	guest := f.user("Guest")
	ws := f.createWorkspace(owner, "Email visibility")
	f.addWorkspaceMember(ws.Id, owner, viewer, "viewer")
	board := f.createBoard(ws.Id, owner, "Emails", nil)
	ownerRole := apigen.RoleInput{Role: "owner"}
	if _, err := f.board.SetBoardMember(as(t.Context(), owner), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: guest, Body: &ownerRole}); err != nil {
		t.Fatal(err)
	}
	ownerEmail := f.emailOf(owner)
	list := func(actor uuid.UUID, q *string) []apigen.Member {
		response, err := f.board.ListBoardMembers(as(t.Context(), actor), apigen.ListBoardMembersRequestObject{BoardId: board.Id, Params: apigen.ListBoardMembersParams{Q: q}})
		if err != nil {
			t.Fatal(err)
		}
		return response.(apigen.ListBoardMembers200JSONResponse).Items
	}
	for _, member := range list(owner, nil) {
		if member.User.Email == nil {
			t.Fatalf("workspace owner sees no email for %s", member.User.Name)
		}
	}
	for _, actor := range []uuid.UUID{viewer, guest} {
		for _, member := range list(actor, nil) {
			if member.User.Email != nil {
				t.Fatalf("caller %s sees email %s", actor, *member.User.Email)
			}
		}
		if found := list(actor, &ownerEmail); len(found) != 0 {
			t.Fatalf("caller %s found members by email: %d", actor, len(found))
		}
	}
	viewerRole := apigen.RoleInput{Role: "viewer"}
	set, err := f.board.SetBoardMember(as(t.Context(), guest), apigen.SetBoardMemberRequestObject{BoardId: board.Id, UserId: viewer, Body: &viewerRole})
	if err != nil {
		t.Fatal(err)
	}
	if member := apigen.Member(set.(apigen.SetBoardMember200JSONResponse)); member.User.Email != nil {
		t.Fatalf("board-only owner got email %s", *member.User.Email)
	}
}

func boardMemberPages(t *testing.T, f *appFixture, ctx context.Context, boardID uuid.UUID, params apigen.ListBoardMembersParams) ([]string, []string) {
	t.Helper()
	var names, cursors []string
	for {
		response, err := f.board.ListBoardMembers(ctx, apigen.ListBoardMembersRequestObject{BoardId: boardID, Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := response.(apigen.ListBoardMembers200JSONResponse)
		for _, item := range page.Items {
			names = append(names, item.User.Name)
		}
		if page.NextCursor == nil {
			break
		}
		cursors = append(cursors, *page.NextCursor)
		params.Cursor = page.NextCursor
	}
	return names, cursors
}
