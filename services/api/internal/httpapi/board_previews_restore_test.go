package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestBoardPreviewPermissions(t *testing.T) {
	f := newRedesignFixture(t)
	requireStatus(t, previewRequest(t, f.public, f.board, "owner", "image/webp", "preview", false), 204)
	for _, tc := range []struct {
		role     string
		put, get int
	}{
		{"owner", 204, 200}, {"editor", 204, 200}, {"commenter", 403, 200}, {"viewer", 403, 200}, {"outsider", 404, 404}, {"", 401, 401},
	} {
		t.Run(tc.role, func(t *testing.T) {
			requireStatus(t, previewRequest(t, f.public, f.board, tc.role, "image/webp", "preview", false), tc.put)
			requireStatus(t, request(t, f.public, "GET", "/api/boards/"+f.board.String()+"/preview", tc.role, ""), tc.get)
		})
	}
}

func TestBoardPreviewValidationAndCache(t *testing.T) {
	f := newRedesignFixture(t)
	path := "/api/boards/" + f.board.String()
	missing := request(t, f.public, "GET", path+"/preview", "owner", "")
	requireStatus(t, missing, 404)
	if !strings.Contains(missing.Body.String(), "not_found") {
		t.Fatal(missing.Body.String())
	}
	for _, tc := range []struct {
		name, contentType, body string
		chunked                 bool
		status                  int
	}{
		{"empty", "image/webp", "", false, 422},
		{"jpeg", "image/jpeg", "preview", false, 422},
		{"too large", "image/webp", strings.Repeat("x", 262145), false, 413},
		{"chunked too large", "image/webp", strings.Repeat("x", 262145), true, 413},
		{"maximum", "image/png", strings.Repeat("x", 262144), false, 204},
		{"webp", "image/webp", "RIFF\x00\xffWEBPpreview", false, 204},
	} {
		t.Run(tc.name, func(t *testing.T) {
			requireStatus(t, previewRequest(t, f.public, f.board, "editor", tc.contentType, tc.body, tc.chunked), tc.status)
		})
	}
	preview := request(t, f.public, "GET", path+"/preview", "viewer", "")
	requireStatus(t, preview, 200)
	if preview.Body.String() != "RIFF\x00\xffWEBPpreview" || preview.Header().Get("Content-Type") != "image/webp" || preview.Header().Get("Cache-Control") != "private, max-age=60" {
		t.Fatalf("preview body=%q headers=%v", preview.Body.String(), preview.Header())
	}
	etag := preview.Header().Get("ETag")
	var board apigen.Board
	current := request(t, f.public, "GET", path, "owner", "")
	requireStatus(t, current, 200)
	if err := json.Unmarshal(current.Body.Bytes(), &board); err != nil {
		t.Fatal(err)
	}
	if board.PreviewUpdatedAt == nil || etag != "\""+strconv.FormatInt(board.PreviewUpdatedAt.UnixMilli(), 10)+"\"" {
		t.Fatalf("preview timestamp=%v etag=%q", board.PreviewUpdatedAt, etag)
	}
	for _, match := range []string{etag, "W/" + etag, "\"old\", " + etag, "*"} {
		req := httptest.NewRequest(http.MethodGet, path+"/preview", nil)
		req.Header.Set("Authorization", "Bearer viewer")
		req.Header.Set("If-None-Match", match)
		response := httptest.NewRecorder()
		f.public.ServeHTTP(response, req)
		requireStatus(t, response, 304)
		if response.Body.Len() != 0 || response.Header().Get("ETag") != etag || response.Header().Get("Cache-Control") != "private, max-age=60" {
			t.Fatalf("cached=%+v", response)
		}
	}
	requireStatus(t, previewRequest(t, f.public, f.board, "editor", "image/png", "new preview", false), 204)
	updated := request(t, f.public, "GET", path+"/preview", "viewer", "")
	requireStatus(t, updated, 200)
	if updated.Header().Get("ETag") == etag || updated.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("updated headers=%v", updated.Header())
	}
	for _, sort := range []string{"name", "-created_at", "-updated_at"} {
		response := request(t, f.public, "GET", "/api/workspaces/"+f.workspace.String()+"/boards?sort="+sort, "viewer", "")
		requireStatus(t, response, 200)
		var boards apigen.BoardList
		if err := json.Unmarshal(response.Body.Bytes(), &boards); err != nil {
			t.Fatal(err)
		}
		if len(boards.Items) != 1 || boards.Items[0].PreviewUpdatedAt == nil {
			t.Fatalf("boards=%+v", boards)
		}
	}
}

func TestRestoreBoardPermissionsAndRetention(t *testing.T) {
	for _, tc := range []struct {
		name, role string
		days       int
		status     int
	}{
		{"owner", "owner", 1, 200},
		{"editor", "editor", 1, 403},
		{"viewer", "viewer", 1, 403},
		{"outsider", "outsider", 1, 404},
		{"anonymous", "", 1, 401},
		{"near expiry", "owner", 29, 200},
		{"expired", "owner", 31, 404},
		{"not deleted", "owner", 0, 409},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newRedesignFixture(t)
			path := "/api/boards/" + f.board.String()
			if tc.days > 0 {
				requireStatus(t, request(t, f.public, "DELETE", path, "owner", ""), 204)
				if _, err := f.pool.Exec(t.Context(), "UPDATE boards SET deleted_at = now() - $2::int * interval '1 day' WHERE id = $1", f.board, tc.days); err != nil {
					t.Fatal(err)
				}
				requireStatus(t, request(t, f.public, "GET", path, "owner", ""), 404)
				requireStatus(t, request(t, f.public, "GET", path+"/preview", "owner", ""), 404)
			}
			restored := request(t, f.public, "POST", path+"/restore", tc.role, "")
			requireStatus(t, restored, tc.status)
			if tc.status == 409 && !strings.Contains(restored.Body.String(), "board_not_deleted") {
				t.Fatal(restored.Body.String())
			}
			if tc.status == 200 {
				var board apigen.Board
				if err := json.Unmarshal(restored.Body.Bytes(), &board); err != nil {
					t.Fatal(err)
				}
				if board.Id != f.board || board.Role != "owner" {
					t.Fatalf("board=%+v", board)
				}
				requireStatus(t, request(t, f.public, "GET", path, "owner", ""), 200)
				listed := request(t, f.public, "GET", "/api/workspaces/"+f.workspace.String()+"/boards", "owner", "")
				requireStatus(t, listed, 200)
				if !strings.Contains(listed.Body.String(), f.board.String()) {
					t.Fatal("restored board absent from list")
				}
			}
		})
	}
}
