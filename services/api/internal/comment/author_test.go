package comment_test

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func assertAuthorProfile(t *testing.T, response any, id uuid.UUID, name string, avatar *string) {
	t.Helper()
	data, err := json.Marshal(response)
	if err != nil {
		t.Fatal(err)
	}
	var decoded struct {
		Author struct {
			ID        uuid.UUID `json:"id"`
			Name      string    `json:"name"`
			AvatarURL *string   `json:"avatar_url"`
			Email     *string   `json:"email"`
		} `json:"author"`
	}
	if err = json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	author := decoded.Author
	if author.ID != id || author.Name != name {
		t.Fatalf("author=%+v, want id=%s name=%q", author, id, name)
	}
	if avatar == nil {
		if author.AvatarURL != nil {
			t.Fatalf("avatar=%q, want null", *author.AvatarURL)
		}
	} else if author.AvatarURL == nil || *author.AvatarURL != *avatar {
		t.Fatalf("avatar=%v, want %q", author.AvatarURL, *avatar)
	}
	if author.Email != nil {
		t.Fatal("author profile exposed an email address")
	}
}

func TestCommentAuthorAvatarRejectsUnsafeURL(t *testing.T) {
	f := newFixture(t)
	owner := f.user("Owner")
	boardID := f.board(owner, nil)
	for _, avatar := range []string{"http://example.com/avatar", "javascript:alert(1)"} {
		t.Run(avatar, func(t *testing.T) {
			if _, err := f.pool.Exec(t.Context(), "UPDATE users SET avatar_url = $2 WHERE id = $1", pgUUID(owner), avatar); err != nil {
				t.Fatal(err)
			}
			thread := f.createThread(boardID, owner, apigen.ThreadInput{Body: "A comment."})
			assertAuthorProfile(t, thread, owner, "Owner", nil)
			assertAuthorProfile(t, thread.Comments[0], owner, "Owner", nil)
		})
	}
}

func TestCommentAuthorProfilesWithoutMembership(t *testing.T) {
	f := newFixture(t)
	owner := f.user("Owner")
	former := f.user("Former editor")
	ai := f.systemUser("Mirro AI")
	boardID := f.board(owner, map[uuid.UUID]string{former: "editor"})
	avatar := "https://avatars.githubusercontent.com/u/123"
	if _, err := f.pool.Exec(t.Context(), "UPDATE users SET avatar_url = $2 WHERE id = $1", pgUUID(former), avatar); err != nil {
		t.Fatal(err)
	}

	thread, err := f.commentSvc.CreateInternalThread(t.Context(), boardID, ai, apigen.ThreadInput{Body: "Clarify the service boundary."})
	if err != nil {
		t.Fatal(err)
	}
	assertAuthorProfile(t, thread, ai, "Mirro AI", nil)
	assertAuthorProfile(t, thread.Comments[0], ai, "Mirro AI", nil)

	reply := f.createComment(thread.Id, former, "I agree.")
	assertAuthorProfile(t, reply, former, "Former editor", &avatar)
	updated, err := f.comments.UpdateComment(as(t.Context(), former), apigen.UpdateCommentRequestObject{
		CommentId: reply.Id,
		Body:      &apigen.CommentInput{Body: "I agree with this finding."},
	})
	if err != nil {
		t.Fatal(err)
	}
	assertAuthorProfile(t, updated, former, "Former editor", &avatar)
	if _, err = f.pool.Exec(t.Context(), "DELETE FROM board_members WHERE board_id = $1 AND user_id = $2", pgUUID(boardID), pgUUID(former)); err != nil {
		t.Fatal(err)
	}

	listed, err := f.comments.ListThreads(as(t.Context(), owner), apigen.ListThreadsRequestObject{BoardId: boardID})
	if err != nil {
		t.Fatal(err)
	}
	page := apigen.ThreadList(listed.(apigen.ListThreads200JSONResponse))
	if len(page.Items) != 1 || len(page.Items[0].Comments) != 2 {
		t.Fatalf("threads=%+v", page.Items)
	}
	assertAuthorProfile(t, page.Items[0], ai, "Mirro AI", nil)
	assertAuthorProfile(t, page.Items[0].Comments[0], ai, "Mirro AI", nil)
	assertAuthorProfile(t, page.Items[0].Comments[1], former, "Former editor", &avatar)

	resolved, err := f.comments.UpdateThread(as(t.Context(), owner), apigen.UpdateThreadRequestObject{
		ThreadId: thread.Id,
		Body:     &apigen.ThreadPatch{Resolved: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	resolvedThread := apigen.Thread(resolved.(apigen.UpdateThread200JSONResponse))
	assertAuthorProfile(t, resolvedThread, ai, "Mirro AI", nil)
	assertAuthorProfile(t, resolvedThread.Comments[1], former, "Former editor", &avatar)
	ordinary := f.createThread(boardID, owner, apigen.ThreadInput{Body: "A human thread."})
	assertAuthorProfile(t, ordinary, owner, "Owner", nil)
}
