package httpapi_test

import (
	"testing"

	"github.com/google/uuid"
)

func TestDeleteWorkspace(t *testing.T) {
	f := newRedesignFixture(t)
	path := "/api/workspaces/" + f.workspace.String()
	second, trashed, otherWorkspace, otherBoard := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(t.Context(), query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO boards(id,workspace_id,name,created_by) VALUES($1,$2,'Second',$3)", second, f.workspace, f.users["owner"])
	exec("INSERT INTO boards(id,workspace_id,name,created_by,deleted_at) VALUES($1,$2,'Trashed',$3,now())", trashed, f.workspace, f.users["owner"])
	exec("INSERT INTO workspaces(id,name,created_by) VALUES($1,'Other',$2)", otherWorkspace, f.users["owner"])
	exec("INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,'owner')", otherWorkspace, f.users["owner"])
	exec("INSERT INTO boards(id,workspace_id,name,created_by) VALUES($1,$2,'Other board',$3)", otherBoard, otherWorkspace, f.users["owner"])

	for _, tc := range []struct {
		role   string
		status int
	}{{"", 401}, {"editor", 403}, {"viewer", 403}, {"outsider", 404}} {
		t.Run(tc.role, func(t *testing.T) {
			requireStatus(t, request(t, f.public, "DELETE", path, tc.role, ""), tc.status)
		})
	}
	var remaining int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM workspaces WHERE id = $1", f.workspace).Scan(&remaining); err != nil || remaining != 1 {
		t.Fatalf("forbidden requests deleted the workspace: count=%d err=%v", remaining, err)
	}

	requireStatus(t, request(t, f.public, "DELETE", path, "owner", ""), 204)
	requireStatus(t, request(t, f.public, "GET", path, "owner", ""), 404)
	requireStatus(t, request(t, f.public, "DELETE", path, "owner", ""), 404)
	requireStatus(t, request(t, f.public, "DELETE", "/api/workspaces/"+uuid.NewString(), "owner", ""), 404)

	var boards, members int
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM boards WHERE workspace_id = $1", f.workspace).Scan(&boards); err != nil {
		t.Fatal(err)
	}
	if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM workspace_members WHERE workspace_id = $1", f.workspace).Scan(&members); err != nil {
		t.Fatal(err)
	}
	if boards != 0 || members != 0 {
		t.Fatalf("boards=%d members=%d", boards, members)
	}
	requireStatus(t, request(t, f.public, "GET", "/api/workspaces/"+otherWorkspace.String(), "owner", ""), 200)

	// One event per live board closes open editors. The trashed and foreign boards stay silent.
	rows, err := f.pool.Query(t.Context(), `SELECT target FROM outbox WHERE kind = 'publish' AND convert_from(payload, 'UTF8')::jsonb->>'type' = 'board.deleted'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	got := map[string]int{}
	for rows.Next() {
		var target string
		if err = rows.Scan(&target); err != nil {
			t.Fatal(err)
		}
		got[target]++
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	want := map[string]int{
		"mirro:board:" + f.board.String() + ":events": 1,
		"mirro:board:" + second.String() + ":events":  1,
	}
	if len(got) != len(want) || got["mirro:board:"+f.board.String()+":events"] != 1 || got["mirro:board:"+second.String()+":events"] != 1 {
		t.Fatalf("board.deleted events=%v want=%v", got, want)
	}
}
