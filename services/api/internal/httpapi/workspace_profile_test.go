package httpapi_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestWorkspaceAppearanceRoutes(t *testing.T) {
	f := newRedesignFixture(t)
	path := "/api/workspaces/" + f.workspace.String()
	for _, tc := range []struct {
		role   string
		status int
	}{{"owner", 200}, {"editor", 403}, {"viewer", 403}, {"outsider", 404}, {"", 401}} {
		t.Run(tc.role, func(t *testing.T) {
			requireStatus(t, request(t, f.public, "PATCH", path, tc.role, `{"icon":"🌿","color":"mint"}`), tc.status)
		})
	}
	for _, tc := range []struct {
		name, body string
		icon       *string
		color      string
	}{
		{"set", `{"name":"Studio","icon":"✂","color":"sky"}`, new("✂"), "sky"},
		{"omit keeps icon", `{"color":"butter"}`, new("✂"), "butter"},
		{"null clears icon", `{"icon":null}`, nil, "butter"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response := request(t, f.public, "PATCH", path, "owner", tc.body)
			requireStatus(t, response, 200)
			var ws apigen.Workspace
			if err := json.Unmarshal(response.Body.Bytes(), &ws); err != nil {
				t.Fatal(err)
			}
			if ws.Name != "Studio" || string(ws.Color) != tc.color || (ws.Icon == nil) != (tc.icon == nil) || ws.Icon != nil && *ws.Icon != *tc.icon {
				t.Fatalf("workspace=%+v", ws)
			}
		})
	}
	for _, body := range []string{
		`{"name":""}`, `{"name":null}`, `{"icon":"123456789"}`, `{"icon":5}`, `{"color":"purple"}`, `{"color":null}`,
	} {
		requireStatus(t, request(t, f.public, "PATCH", path, "owner", body), 422)
	}
	for _, sort := range []string{"name", "-created_at"} {
		response := request(t, f.public, "GET", "/api/workspaces?sort="+sort, "viewer", "")
		requireStatus(t, response, 200)
		var list apigen.WorkspaceList
		if err := json.Unmarshal(response.Body.Bytes(), &list); err != nil {
			t.Fatal(err)
		}
		if len(list.Items) != 1 || list.Items[0].Icon != nil || list.Items[0].Color != "butter" {
			t.Fatalf("list=%+v", list)
		}
	}
}

func TestProfileRoutes(t *testing.T) {
	f := newRedesignFixture(t)
	for _, tc := range []struct {
		name, body  string
		status      int
		avatar      *string
		field, code string
	}{
		{name: "set", body: `{"name":"Olive","avatar_url":"https://example.com/avatar.png"}`, status: 200, avatar: new("https://example.com/avatar.png")},
		{name: "omit keeps photo", body: `{"name":"Olive"}`, status: 200, avatar: new("https://example.com/avatar.png")},
		{name: "clear photo", body: `{"avatar_url":null}`, status: 200},
		{name: "http", body: `{"avatar_url":"http://example.com/a"}`, status: 422, field: "avatar_url", code: "https_required"},
		{name: "credentials", body: `{"avatar_url":"https://user:pass@example.com/a"}`, status: 422, field: "avatar_url", code: "https_required"},
		{name: "no host", body: `{"avatar_url":"https:///a"}`, status: 422, field: "avatar_url", code: "https_required"},
		{name: "too long url", body: `{"avatar_url":"https://example.com/` + strings.Repeat("x", 500) + `"}`, status: 422},
		{name: "empty name", body: `{"name":""}`, status: 422},
		{name: "null name", body: `{"name":null}`, status: 422},
		{name: "long name", body: `{"name":"` + strings.Repeat("x", 81) + `"}`, status: 422},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response := request(t, f.public, "PATCH", "/api/me", "owner", tc.body)
			requireStatus(t, response, tc.status)
			if tc.status == 200 {
				var user apigen.User
				if err := json.Unmarshal(response.Body.Bytes(), &user); err != nil {
					t.Fatal(err)
				}
				if user.Name != "Olive" || user.Id != f.users["owner"] || (user.AvatarUrl == nil) != (tc.avatar == nil) || user.AvatarUrl != nil && *user.AvatarUrl != *tc.avatar {
					t.Fatalf("profile=%+v", user)
				}
			}
			if tc.field != "" {
				var body struct {
					Error struct {
						Details []struct{ Field, Code string }
					}
				}
				if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if len(body.Error.Details) != 1 || body.Error.Details[0].Field != tc.field || body.Error.Details[0].Code != tc.code {
					t.Fatal(response.Body.String())
				}
			}
		})
	}
	requireStatus(t, request(t, f.public, "PATCH", "/api/me", "", `{"name":"No"}`), 401)
	current := request(t, f.public, "GET", "/api/me", "owner", "")
	requireStatus(t, current, 200)
	if !strings.Contains(current.Body.String(), `"name":"Olive"`) {
		t.Fatal(current.Body.String())
	}
	other := request(t, f.public, "GET", "/api/me", "viewer", "")
	requireStatus(t, other, 200)
	if strings.Contains(other.Body.String(), "Olive") {
		t.Fatal("profile updated another user")
	}
}

func TestPreferenceRoutes(t *testing.T) {
	f := newRedesignFixture(t)
	read := func(role string) apigen.Preferences {
		t.Helper()
		response := request(t, f.public, "GET", "/api/me/preferences", role, "")
		requireStatus(t, response, 200)
		var preferences apigen.Preferences
		if err := json.Unmarshal(response.Body.Bytes(), &preferences); err != nil {
			t.Fatal(err)
		}
		return preferences
	}
	if got := read("owner"); got.Theme != "system" || got.Contrast != "system" || got.Saved {
		t.Fatalf("defaults=%+v", got)
	}
	requireStatus(t, request(t, f.public, "PUT", "/api/me/preferences", "owner", `{"theme":"dark","contrast":"more"}`), 200)
	requireStatus(t, request(t, f.public, "PUT", "/api/me/preferences", "owner", `{"theme":"light","contrast":"more"}`), 200)
	if got := read("owner"); got.Theme != "light" || got.Contrast != "more" || !got.Saved {
		t.Fatalf("saved=%+v", got)
	}
	if got := read("viewer"); got.Theme != "system" || got.Contrast != "system" || got.Saved {
		t.Fatalf("other person=%+v", got)
	}
	for _, body := range []string{`{"theme":"sepia","contrast":"more"}`, `{"theme":"dark","contrast":"less"}`, `{"theme":"dark"}`, `{}`} {
		requireStatus(t, request(t, f.public, "PUT", "/api/me/preferences", "owner", body), 422)
	}
	requireStatus(t, request(t, f.public, "GET", "/api/me/preferences", "", ""), 401)
	requireStatus(t, request(t, f.public, "PUT", "/api/me/preferences", "", `{"theme":"dark","contrast":"more"}`), 401)
}
