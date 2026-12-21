package sharelink_test

import (
	"crypto/sha256"
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
)

func TestShareLinkLifecycle(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	member := f.user("member")
	workspace := f.createWorkspace(owner, "Share")
	board := f.createBoard(workspace.Id, owner, "Shared board")

	link := f.createLink(board.Id, owner, "viewer", nil)
	if link.Token == "" || link.Id == uuid.Nil || link.BoardId != board.Id || link.Role != "viewer" || link.CreatedBy != owner {
		t.Fatalf("created link=%+v", link)
	}
	if link.ExpiresAt != nil || link.RevokedAt != nil {
		t.Fatalf("created link timestamps=%+v", link)
	}
	sum := sha256.Sum256([]byte(link.Token))
	var stored []byte
	if err := f.pool.QueryRow(t.Context(), "SELECT token_hash FROM share_links WHERE id = $1", pgUUID(link.Id)).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(stored, sum[:]) || slices.Equal(stored, []byte(link.Token)) {
		t.Fatal("share link token is not stored as its SHA-256 digest")
	}

	response, err := f.sharelink.ListShareLinks(as(t.Context(), owner), apigen.ListShareLinksRequestObject{BoardId: board.Id})
	if err != nil {
		t.Fatal(err)
	}
	list := apigen.ShareLinkList(response.(apigen.ListShareLinks200JSONResponse))
	if len(list.Items) != 1 || list.NextCursor != nil {
		t.Fatalf("list=%+v", list)
	}
	got := list.Items[0]
	if got.Id != link.Id || got.BoardId != board.Id || got.Role != "viewer" || got.CreatedBy != owner || got.ExpiresAt != nil || got.RevokedAt != nil {
		t.Fatalf("listed link=%+v", got)
	}

	f.clearOutbox()
	accepted, err := f.sharelink.AcceptShareLink(as(t.Context(), member), apigen.AcceptShareLinkRequestObject{Token: link.Token})
	if err != nil {
		t.Fatal(err)
	}
	acceptedBoard := apigen.Board(accepted.(apigen.AcceptShareLink200JSONResponse))
	if acceptedBoard.Id != board.Id || acceptedBoard.Name != board.Name || acceptedBoard.Role != "viewer" {
		t.Fatalf("accepted board=%+v", acceptedBoard)
	}
	if !slices.Equal(acceptedBoard.Capabilities, authz.APICapabilities(authz.RoleViewer)) {
		t.Fatalf("accepted capabilities=%v", acceptedBoard.Capabilities)
	}
	role, err := f.authz.Authorize(t.Context(), member, board.Id, authz.BoardRead)
	if err != nil || role != authz.RoleViewer {
		t.Fatalf("member role=%s err=%v", role, err)
	}
	if _, err = f.authz.Authorize(t.Context(), member, board.Id, authz.BoardEdit); !isCode(err, "forbidden") {
		t.Fatalf("viewer edit err=%v", err)
	}
	events := f.boardEvents(board.Id)
	if len(events) != 1 {
		t.Fatalf("membership events=%d", len(events))
	}
	var event apigen.MembershipChangedEvent
	if err = json.Unmarshal(events[0].Payload, &event); err != nil {
		t.Fatal(err)
	}
	if event.Type != apigen.MembershipChanged || event.BoardId != board.Id || event.UserId != member || event.Caps == nil || !slices.Equal(*event.Caps, authz.APICapabilities(authz.RoleViewer)) {
		t.Fatalf("membership event=%+v", event)
	}

	replay, err := f.sharelink.AcceptShareLink(as(t.Context(), member), apigen.AcceptShareLinkRequestObject{Token: link.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(replay.(apigen.AcceptShareLink200JSONResponse)).Role != "viewer" {
		t.Fatal("replay changed viewer role")
	}
	ownerAccept, err := f.sharelink.AcceptShareLink(as(t.Context(), owner), apigen.AcceptShareLinkRequestObject{Token: link.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(ownerAccept.(apigen.AcceptShareLink200JSONResponse)).Role != "owner" {
		t.Fatal("owner downgraded by viewer link")
	}
}

func TestShareLinkRevokeAndExpiry(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	outsider := f.user("outsider")
	workspace := f.createWorkspace(owner, "Links")
	board := f.createBoard(workspace.Id, owner, "Board")
	link := f.createLink(board.Id, owner, "editor", nil)

	if _, err := f.sharelink.RevokeShareLink(as(t.Context(), owner), apigen.RevokeShareLinkRequestObject{BoardId: board.Id, LinkId: link.Id}); err != nil {
		t.Fatal(err)
	}
	_, err := f.sharelink.AcceptShareLink(as(t.Context(), outsider), apigen.AcceptShareLinkRequestObject{Token: link.Token})
	expectCode(t, "accept revoked", err, "link_expired")
	if apperr.Statuses["link_expired"] != 410 {
		t.Fatalf("link_expired status=%d", apperr.Statuses["link_expired"])
	}
	_, err = f.sharelink.RevokeShareLink(as(t.Context(), owner), apigen.RevokeShareLinkRequestObject{BoardId: board.Id, LinkId: link.Id})
	expectCode(t, "revoke twice", err, "link_not_found")
	_, err = f.sharelink.RevokeShareLink(as(t.Context(), owner), apigen.RevokeShareLinkRequestObject{BoardId: board.Id, LinkId: uuid.New()})
	expectCode(t, "revoke missing", err, "link_not_found")
	other := f.createBoard(workspace.Id, owner, "Other")
	_, err = f.sharelink.RevokeShareLink(as(t.Context(), owner), apigen.RevokeShareLinkRequestObject{BoardId: other.Id, LinkId: link.Id})
	expectCode(t, "revoke wrong board", err, "link_not_found")

	past := time.Now().Add(-time.Minute)
	expired := f.createLink(board.Id, owner, "viewer", &past)
	_, err = f.sharelink.AcceptShareLink(as(t.Context(), outsider), apigen.AcceptShareLinkRequestObject{Token: expired.Token})
	expectCode(t, "accept expired", err, "link_expired")
	_, err = f.sharelink.AcceptShareLink(as(t.Context(), outsider), apigen.AcceptShareLinkRequestObject{Token: "missing-token"})
	expectCode(t, "accept unknown", err, "link_expired")

	future := time.Now().Add(time.Hour)
	futureLink := f.createLink(board.Id, owner, "commenter", &future)
	if futureLink.ExpiresAt == nil || futureLink.ExpiresAt.Before(time.Now()) {
		t.Fatalf("future expiry=%v", futureLink.ExpiresAt)
	}
	if _, err = f.sharelink.AcceptShareLink(as(t.Context(), outsider), apigen.AcceptShareLinkRequestObject{Token: futureLink.Token}); err != nil {
		t.Fatal(err)
	}
	response, err := f.sharelink.ListShareLinks(as(t.Context(), owner), apigen.ListShareLinksRequestObject{BoardId: board.Id})
	if err != nil {
		t.Fatal(err)
	}
	list := apigen.ShareLinkList(response.(apigen.ListShareLinks200JSONResponse))
	var revokedFound bool
	for _, item := range list.Items {
		if item.Id == link.Id {
			revokedFound = item.RevokedAt != nil
		}
	}
	if !revokedFound {
		t.Fatal("revoked link is not listed with revoked_at")
	}

	deletedBoard := f.createBoard(workspace.Id, owner, "Deleted")
	deletedLink := f.createLink(deletedBoard.Id, owner, "viewer", nil)
	if _, err = f.board.DeleteBoard(as(t.Context(), owner), apigen.DeleteBoardRequestObject{BoardId: deletedBoard.Id}); err != nil {
		t.Fatal(err)
	}
	_, err = f.sharelink.AcceptShareLink(as(t.Context(), f.user("late")), apigen.AcceptShareLinkRequestObject{Token: deletedLink.Token})
	expectCode(t, "accept deleted board", err, "link_expired")

	var count int
	if err = f.pool.QueryRow(t.Context(), "SELECT count(*) FROM board_members WHERE board_id = $1 AND user_id = $2", pgUUID(board.Id), pgUUID(outsider)).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("outsider board member rows=%d", count)
	}
}

func TestShareLinkNoDowngrade(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	workspaceMember := f.user("workspace-member")
	boardMember := f.user("board-member")
	promoted := f.user("promoted")
	workspace := f.createWorkspace(owner, "Roles")
	f.addWorkspaceMember(workspace.Id, owner, workspaceMember, "editor")
	board := f.createBoard(workspace.Id, owner, "Board")
	f.setBoardMember(board.Id, owner, boardMember, "editor")
	f.setBoardMember(board.Id, owner, promoted, "commenter")

	viewerLink := f.createLink(board.Id, owner, "viewer", nil)
	accepted, err := f.sharelink.AcceptShareLink(as(t.Context(), workspaceMember), apigen.AcceptShareLinkRequestObject{Token: viewerLink.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(accepted.(apigen.AcceptShareLink200JSONResponse)).Role != "editor" {
		t.Fatal("workspace editor downgraded by viewer link")
	}
	role, err := f.authz.Authorize(t.Context(), workspaceMember, board.Id, authz.BoardEdit)
	if err != nil || role != authz.RoleEditor {
		t.Fatalf("workspace member effective role=%s err=%v", role, err)
	}

	accepted, err = f.sharelink.AcceptShareLink(as(t.Context(), boardMember), apigen.AcceptShareLinkRequestObject{Token: viewerLink.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(accepted.(apigen.AcceptShareLink200JSONResponse)).Role != "editor" {
		t.Fatal("board editor downgraded by viewer link")
	}
	var boardRole string
	if err = f.pool.QueryRow(t.Context(), "SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2", pgUUID(board.Id), pgUUID(boardMember)).Scan(&boardRole); err != nil {
		t.Fatal(err)
	}
	if boardRole != "editor" {
		t.Fatalf("board member role=%s", boardRole)
	}

	editorLink := f.createLink(board.Id, owner, "editor", nil)
	accepted, err = f.sharelink.AcceptShareLink(as(t.Context(), promoted), apigen.AcceptShareLinkRequestObject{Token: editorLink.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(accepted.(apigen.AcceptShareLink200JSONResponse)).Role != "editor" {
		t.Fatal("commenter was not promoted by editor link")
	}
	if err = f.pool.QueryRow(t.Context(), "SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2", pgUUID(board.Id), pgUUID(promoted)).Scan(&boardRole); err != nil {
		t.Fatal(err)
	}
	if boardRole != "editor" {
		t.Fatalf("promoted role=%s", boardRole)
	}

	ownerLink := f.createLink(board.Id, owner, "owner", nil)
	accepted, err = f.sharelink.AcceptShareLink(as(t.Context(), boardMember), apigen.AcceptShareLinkRequestObject{Token: ownerLink.Token})
	if err != nil {
		t.Fatal(err)
	}
	if apigen.Board(accepted.(apigen.AcceptShareLink200JSONResponse)).Role != "owner" {
		t.Fatal("editor was not promoted by owner link")
	}
}

func TestShareLinkRoleLimits(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	editor := f.user("editor")
	commenter := f.user("commenter")
	viewer := f.user("viewer")
	outsider := f.user("outsider")
	workspace := f.createWorkspace(owner, "Limits")
	f.addWorkspaceMember(workspace.Id, owner, editor, "editor")
	f.addWorkspaceMember(workspace.Id, owner, commenter, "commenter")
	f.addWorkspaceMember(workspace.Id, owner, viewer, "viewer")
	board := f.createBoard(workspace.Id, owner, "Board")
	link := f.createLink(board.Id, owner, "viewer", nil)

	cases := []struct {
		name     string
		actor    uuid.UUID
		allowed  bool
		denyCode string
	}{
		{"owner", owner, true, ""},
		{"editor", editor, false, "forbidden"},
		{"commenter", commenter, false, "forbidden"},
		{"viewer", viewer, false, "forbidden"},
		{"outsider", outsider, false, "board_not_found"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx := as(t.Context(), tc.actor)
			_, err := f.sharelink.ListShareLinks(ctx, apigen.ListShareLinksRequestObject{BoardId: board.Id})
			expectCode(t, "list links", err, tc.denyCode)
			body := apigen.ShareLinkInput{Role: "viewer"}
			_, err = f.sharelink.CreateShareLink(ctx, apigen.CreateShareLinkRequestObject{BoardId: board.Id, Body: &body})
			expectCode(t, "create link", err, tc.denyCode)
			if !tc.allowed {
				_, err = f.sharelink.RevokeShareLink(ctx, apigen.RevokeShareLinkRequestObject{BoardId: board.Id, LinkId: link.Id})
				expectCode(t, "revoke link", err, tc.denyCode)
			}
			wantStatus := 0
			if !tc.allowed {
				wantStatus = 403
				if tc.denyCode == "board_not_found" {
					wantStatus = 404
				}
				if apperr.Statuses[tc.denyCode] != wantStatus {
					t.Fatalf("status[%s]=%d want=%d", tc.denyCode, apperr.Statuses[tc.denyCode], wantStatus)
				}
			}
			_ = wantStatus
		})
	}

	ctx := as(t.Context(), owner)
	invalid := apigen.ShareLinkInput{Role: "invalid"}
	_, err := f.sharelink.CreateShareLink(ctx, apigen.CreateShareLinkRequestObject{BoardId: board.Id, Body: &invalid})
	expectCode(t, "invalid role", err, "validation_error")
	_, err = f.sharelink.CreateShareLink(ctx, apigen.CreateShareLinkRequestObject{BoardId: board.Id})
	expectCode(t, "missing body", err, "validation_error")
	badSort := apigen.ListShareLinksParamsSort("name")
	_, err = f.sharelink.ListShareLinks(ctx, apigen.ListShareLinksRequestObject{BoardId: board.Id, Params: apigen.ListShareLinksParams{Sort: &badSort}})
	expectCode(t, "invalid sort", err, "validation_error")
	_, err = f.sharelink.ListShareLinks(t.Context(), apigen.ListShareLinksRequestObject{BoardId: board.Id})
	expectCode(t, "anonymous list", err, "unauthenticated")
	_, err = f.sharelink.AcceptShareLink(t.Context(), apigen.AcceptShareLinkRequestObject{Token: "anything"})
	expectCode(t, "anonymous accept", err, "unauthenticated")

	if _, err = f.sharelink.RevokeShareLink(ctx, apigen.RevokeShareLinkRequestObject{BoardId: board.Id, LinkId: link.Id}); err != nil {
		t.Fatalf("owner revoke: %v", err)
	}
}

func TestListShareLinksPagination(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	workspace := f.createWorkspace(owner, "Pagination")
	board := f.createBoard(workspace.Id, owner, "Board")
	created := make([]uuid.UUID, 5)
	for i := range created {
		created[i] = f.createLink(board.Id, owner, "viewer", nil).Id
	}
	rows, err := f.pool.Query(t.Context(), "SELECT id FROM share_links WHERE board_id = $1 ORDER BY created_at DESC, id DESC", pgUUID(board.Id))
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var want []uuid.UUID
	for rows.Next() {
		var id [16]byte
		if err = rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		want = append(want, uuid.UUID(id))
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	limit := 2
	sort := apigen.ListShareLinksParamsSortMinusCreatedAt
	params := apigen.ListShareLinksParams{Limit: &limit, Sort: &sort}
	var got []uuid.UUID
	var cursor *string
	for {
		response, err := f.sharelink.ListShareLinks(as(t.Context(), owner), apigen.ListShareLinksRequestObject{BoardId: board.Id, Params: params})
		if err != nil {
			t.Fatal(err)
		}
		page := apigen.ShareLinkList(response.(apigen.ListShareLinks200JSONResponse))
		for _, item := range page.Items {
			got = append(got, item.Id)
		}
		if page.NextCursor == nil {
			break
		}
		if cursor == nil {
			cursor = page.NextCursor
		}
		params.Cursor = page.NextCursor
	}
	if !slices.Equal(got, want) || len(got) != len(created) {
		t.Fatalf("paged ids=%v want=%v", got, want)
	}
	badCursor := "not-a-cursor"
	_, err = f.sharelink.ListShareLinks(as(t.Context(), owner), apigen.ListShareLinksRequestObject{BoardId: board.Id, Params: apigen.ListShareLinksParams{Cursor: &badCursor}})
	expectCode(t, "bad cursor", err, "invalid_cursor")
	codec := pagination.NewCodec("test-cursor-key")
	mismatch, err := codec.Encode(pagination.Cursor{Sort: "name", Key: "x", ID: uuid.New()})
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.sharelink.ListShareLinks(as(t.Context(), owner), apigen.ListShareLinksRequestObject{BoardId: board.Id, Params: apigen.ListShareLinksParams{Cursor: &mismatch}})
	expectCode(t, "sort mismatch cursor", err, "invalid_cursor")
	_ = cursor
}
