package httpapi_test

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

func TestCommentReactionRoutes(t *testing.T) {
	f := newRedesignFixture(t)
	path := "/api/boards/" + f.board.String() + "/threads"
	response := request(t, f.public, "POST", path, "owner", `{"body":"Hello","anchor_x":0,"anchor_y":0}`)
	requireStatus(t, response, 201)
	var thread apigen.Thread
	if err := json.Unmarshal(response.Body.Bytes(), &thread); err != nil {
		t.Fatal(err)
	}
	commentID := thread.Comments[0].Id
	reactionPath := "/api/comments/" + commentID.String() + "/reactions/"
	for _, tc := range []struct {
		role   string
		status int
	}{{"owner", 204}, {"editor", 204}, {"commenter", 204}, {"viewer", 403}, {"outsider", 404}, {"", 401}} {
		t.Run(tc.role, func(t *testing.T) {
			requireStatus(t, request(t, f.public, "PUT", reactionPath+"heart", tc.role, ""), tc.status)
			requireStatus(t, request(t, f.public, "DELETE", reactionPath+"heart", tc.role, ""), tc.status)
		})
	}
	for _, reaction := range []string{"eyes", "heart", "thumbs_up", "tada", "smile", "thinking"} {
		requireStatus(t, request(t, f.public, "PUT", reactionPath+reaction, "owner", ""), 204)
		requireStatus(t, request(t, f.public, "PUT", reactionPath+reaction, "owner", ""), 204)
	}
	requireStatus(t, request(t, f.public, "PUT", reactionPath+"heart", "editor", ""), 204)
	for _, role := range []string{"owner", "editor", "viewer"} {
		listed := request(t, f.public, "GET", path, role, "")
		requireStatus(t, listed, 200)
		var threads apigen.ThreadList
		if err := json.Unmarshal(listed.Body.Bytes(), &threads); err != nil {
			t.Fatal(err)
		}
		want := []apigen.CommentReaction{}
		for _, reaction := range []apigen.Reaction{"thumbs_up", "heart", "tada", "smile", "thinking", "eyes"} {
			count := 1
			if reaction == "heart" {
				count = 2
			}
			want = append(want, apigen.CommentReaction{Reaction: reaction, Count: count, Mine: role == "owner" || role == "editor" && reaction == "heart"})
		}
		if !reflect.DeepEqual(threads.Items[0].Comments[0].Reactions, want) {
			t.Fatalf("%s reactions=%+v want=%+v", role, threads.Items[0].Comments[0].Reactions, want)
		}
	}
	for range 2 {
		requireStatus(t, request(t, f.public, "DELETE", reactionPath+"eyes", "owner", ""), 204)
	}
	listed := request(t, f.public, "GET", path, "owner", "")
	var threads apigen.ThreadList
	if err := json.Unmarshal(listed.Body.Bytes(), &threads); err != nil {
		t.Fatal(err)
	}
	if len(threads.Items[0].Comments[0].Reactions) != 5 {
		t.Fatalf("zero count reaction retained: %+v", threads)
	}
	requireStatus(t, request(t, f.public, "PUT", reactionPath+"bogus", "owner", ""), 422)
	var events int
	if err := f.pool.QueryRow(t.Context(), `SELECT count(*) FROM outbox WHERE convert_from(payload, 'UTF8')::jsonb->>'type' = 'comment.updated' AND convert_from(payload, 'UTF8')::jsonb->>'comment_id' = $1`, commentID.String()).Scan(&events); err != nil {
		t.Fatal(err)
	}
	if events == 0 {
		t.Fatal("reaction changes published no comment.updated event")
	}
	requireStatus(t, request(t, f.public, "DELETE", "/api/comments/"+commentID.String(), "owner", ""), 204)
	requireStatus(t, request(t, f.public, "PUT", reactionPath+"heart", "editor", ""), 404)
}

func TestNotificationNames(t *testing.T) {
	f := newRedesignFixture(t)
	for _, actor := range []bool{true, false} {
		err := postgres.InTx(t.Context(), f.pool, func(tx pgx.Tx) error {
			notice := notification.Notice{UserID: f.users["viewer"], Kind: notification.KindReply, BoardID: f.board}
			if actor {
				id := f.users["owner"]
				notice.ActorID = &id
			}
			created, err := notification.Notify(t.Context(), tx, notice)
			if err != nil {
				return err
			}
			if created.BoardName != "AI board" || (created.ActorName != nil) != actor || actor && *created.ActorName != "owner@test.local" {
				t.Fatalf("created=%+v", created)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	response := request(t, f.public, "GET", "/api/notifications", "viewer", "")
	requireStatus(t, response, 200)
	var list apigen.NotificationList
	if err := json.Unmarshal(response.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Items) != 2 || list.Items[0].BoardName != "AI board" || list.Items[0].ActorName != nil || list.Items[1].ActorName == nil || *list.Items[1].ActorName != "owner@test.local" {
		t.Fatalf("notifications=%+v", list)
	}
	var events int
	if err := f.pool.QueryRow(t.Context(), `SELECT count(*) FROM outbox WHERE convert_from(payload, 'UTF8')::jsonb->>'type' = 'notification.created' AND convert_from(payload, 'UTF8')::jsonb->'notification'->>'board_name' = 'AI board' AND convert_from(payload, 'UTF8')::jsonb->'notification' ? 'actor_name'`).Scan(&events); err != nil {
		t.Fatal(err)
	}
	if events != 2 {
		t.Fatalf("notification events with names=%d", events)
	}
}
