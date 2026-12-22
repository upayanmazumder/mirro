package comment_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	vk "github.com/valkey-io/valkey-go"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/comment"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/outbox"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/testkit"
	platformvalkey "github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
)

var suite *testkit.Suite

func TestMain(m *testing.M) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	var err error
	suite, err = testkit.Start(ctx)
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	code := m.Run()
	ctx, cancel = context.WithTimeout(context.Background(), 20*time.Second)
	if err = suite.Close(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		code = 1
	}
	cancel()
	os.Exit(code)
}

type fixture struct {
	t          *testing.T
	pool       *pgxpool.Pool
	comments   *comment.Handler
	notices    *notification.Handler
	commentSvc *comment.Service
	authorizer *authz.Authorizer
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	pool, err := postgres.Open(t.Context(), suite.Database(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	codec := pagination.NewCodec("test-cursor-key")
	authorizer := authz.New(pool)
	commentService := comment.NewService(pool, codec)
	notificationService := notification.NewService(pool, codec)
	return &fixture{
		t:          t,
		pool:       pool,
		comments:   comment.NewHandler(commentService, authorizer),
		notices:    notification.NewHandler(notificationService),
		commentSvc: commentService,
		authorizer: authorizer,
	}
}

func (f *fixture) user(label string) uuid.UUID {
	f.t.Helper()
	email := fmt.Sprintf("%s-%s@example.com", label, uuid.NewString())
	var id pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id", email, label).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(id.Bytes)
}

func (f *fixture) systemUser(label string) uuid.UUID {
	f.t.Helper()
	email := fmt.Sprintf("%s-%s@eval.mirro.local", label, uuid.NewString())
	var id pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO users (email, name, is_system) VALUES ($1, $2, true) RETURNING id", email, label).Scan(&id); err != nil {
		f.t.Fatal(err)
	}
	return uuid.UUID(id.Bytes)
}

func (f *fixture) board(owner uuid.UUID, members map[uuid.UUID]string) uuid.UUID {
	f.t.Helper()
	var workspaceID, boardID pgtype.UUID
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO workspaces (name, created_by) VALUES ('Comments', $1) RETURNING id", pgUUID(owner)).Scan(&workspaceID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", workspaceID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	if err := f.pool.QueryRow(f.t.Context(), "INSERT INTO boards (workspace_id, name, created_by) VALUES ($1, 'Comments', $2) RETURNING id", workspaceID, pgUUID(owner)).Scan(&boardID); err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'owner')", boardID, pgUUID(owner)); err != nil {
		f.t.Fatal(err)
	}
	for member, role := range members {
		if _, err := f.pool.Exec(f.t.Context(), "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", boardID, pgUUID(member), role); err != nil {
			f.t.Fatal(err)
		}
	}
	return uuid.UUID(boardID.Bytes)
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func as(ctx context.Context, userID uuid.UUID) context.Context {
	return auth.WithIdentity(ctx, auth.Identity{UserID: userID})
}

func (f *fixture) createThread(boardID, actor uuid.UUID, input apigen.ThreadInput) apigen.Thread {
	f.t.Helper()
	response, err := f.comments.CreateThread(as(f.t.Context(), actor), apigen.CreateThreadRequestObject{BoardId: boardID, Body: &input})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Thread(response.(apigen.CreateThread201JSONResponse))
}

func (f *fixture) createComment(threadID, actor uuid.UUID, body string) apigen.Comment {
	f.t.Helper()
	input := apigen.CommentInput{Body: body}
	response, err := f.comments.CreateComment(as(f.t.Context(), actor), apigen.CreateCommentRequestObject{ThreadId: threadID, Body: &input})
	if err != nil {
		f.t.Fatal(err)
	}
	return apigen.Comment(response.(apigen.CreateComment201JSONResponse))
}

func isCode(err error, code string) bool {
	if err == nil {
		return false
	}
	var domain *apperr.Error
	return errors.As(err, &domain) && domain.Code == code
}

func expectCode(t *testing.T, name string, err error, code string) {
	t.Helper()
	if code == "" {
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", name, err)
		}
		return
	}
	if !isCode(err, code) {
		t.Fatalf("%s: want code %q, got %v", name, code, err)
	}
}

type outboxRow struct {
	Target  string
	Payload []byte
}

func outboxRows(t *testing.T, f *fixture, target string) []outboxRow {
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

func clearOutbox(t *testing.T, f *fixture) {
	t.Helper()
	if _, err := f.pool.Exec(t.Context(), "DELETE FROM outbox"); err != nil {
		t.Fatal(err)
	}
}

type noticeRow struct {
	Kind      string
	UserID    uuid.UUID
	BoardID   uuid.UUID
	ThreadID  uuid.UUID
	CommentID uuid.UUID
	ActorID   uuid.UUID
}

func notificationsFor(t *testing.T, f *fixture, boardID uuid.UUID) []noticeRow {
	t.Helper()
	rows, err := f.pool.Query(t.Context(), "SELECT kind, user_id, board_id, thread_id, comment_id, actor_id FROM notifications WHERE board_id = $1 ORDER BY id", pgUUID(boardID))
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var result []noticeRow
	for rows.Next() {
		var item noticeRow
		if err = rows.Scan(&item.Kind, &item.UserID, &item.BoardID, &item.ThreadID, &item.CommentID, &item.ActorID); err != nil {
			t.Fatal(err)
		}
		result = append(result, item)
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestParseMentions(t *testing.T) {
	first := uuid.New()
	second := uuid.New()
	cases := []struct {
		name string
		body string
		want []uuid.UUID
	}{
		{"plain", "hello world", nil},
		{"single", fmt.Sprintf("@[Ada Lovelace](user:%s) check this", first), []uuid.UUID{first}},
		{"multiple in order", fmt.Sprintf("@[A](user:%s) and @[B](user:%s)", first, second), []uuid.UUID{first, second}},
		{"duplicates", fmt.Sprintf("@[A](user:%s) @[A](user:%s)", first, first), []uuid.UUID{first}},
		{"malformed marker", fmt.Sprintf("@[A](user:%s", first), nil},
		{"invalid uuid", "@[A](user:not-a-uuid)", nil},
		{"nested brackets", fmt.Sprintf("@[A [x]](user:%s)", first), nil},
		{"empty name", fmt.Sprintf("@[](user:%s)", first), []uuid.UUID{first}},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			got := comment.ParseMentions(testCase.body)
			if !reflect.DeepEqual(got, testCase.want) {
				t.Fatalf("got=%v want=%v", got, testCase.want)
			}
		})
	}
}

func FuzzParseMentions(f *testing.F) {
	first := uuid.New().String()
	second := uuid.New().String()
	f.Add("no mentions")
	f.Add(fmt.Sprintf("@[Name](user:%s)", first))
	f.Add(fmt.Sprintf("@[One](user:%s) @[Two](user:%s)", first, second))
	f.Add("@[](user:)")
	f.Add("@[Unclosed](user:" + first)
	f.Fuzz(func(t *testing.T, body string) {
		ids := comment.ParseMentions(body)
		seen := make(map[uuid.UUID]struct{}, len(ids))
		for _, id := range ids {
			if _, ok := seen[id]; ok {
				t.Fatalf("duplicate id %s", id)
			}
			seen[id] = struct{}{}
			if !strings.Contains(strings.ToLower(body), "(user:"+id.String()+")") {
				t.Fatalf("id %s not present in %q", id, body)
			}
		}
		if !strings.Contains(strings.ToLower(body), "](user:") && len(ids) != 0 {
			t.Fatalf("parsed %v without token in %q", ids, body)
		}
	})
}

func TestMentionAndReplyFanOut(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	editor := f.user("editor")
	commenter := f.user("commenter")
	viewer := f.user("viewer")
	outsider := f.user("outsider")
	boardID := f.board(owner, map[uuid.UUID]string{editor: "editor", commenter: "commenter", viewer: "viewer"})
	objectID := "obj-1"
	thread := f.createThread(boardID, owner, apigen.ThreadInput{
		ObjectId: &objectID,
		AnchorX:  10,
		AnchorY:  20,
		Body:     fmt.Sprintf("@[Editor](user:%s) @[Viewer](user:%s) @[Outsider](user:%s) @[Owner](user:%s) hi", editor, viewer, outsider, owner),
	})
	if thread.ObjectId == nil || *thread.ObjectId != objectID || thread.AnchorX != 10 || thread.AnchorY != 20 {
		t.Fatalf("thread=%+v", thread)
	}
	if len(thread.Comments) != 1 {
		t.Fatalf("comments=%d", len(thread.Comments))
	}
	first := thread.Comments[0]
	if !slices.Equal(first.Mentions, []uuid.UUID{editor, viewer, owner}) {
		t.Fatalf("mentions=%v", first.Mentions)
	}
	rows := notificationsFor(t, f, boardID)
	if len(rows) != 2 {
		t.Fatalf("notifications=%+v", rows)
	}
	recipients := map[uuid.UUID]bool{}
	for _, row := range rows {
		if row.Kind != notification.KindMention || row.ActorID != owner || row.ThreadID != thread.Id || row.CommentID != first.Id || row.BoardID != boardID {
			t.Fatalf("row=%+v", row)
		}
		recipients[row.UserID] = true
	}
	if !recipients[editor] || !recipients[viewer] || len(recipients) != 2 {
		t.Fatalf("mention recipients=%v", recipients)
	}
	boardEvents := outboxRows(t, f, fmt.Sprintf("mirro:board:%s:events", boardID))
	if len(boardEvents) != 1 {
		t.Fatalf("board events=%d", len(boardEvents))
	}
	var created apigen.CommentCreatedEvent
	if err := json.Unmarshal(boardEvents[0].Payload, &created); err != nil {
		t.Fatal(err)
	}
	if created.Type != apigen.CommentCreated || created.BoardId != boardID || created.ThreadId != thread.Id || created.CommentId != first.Id {
		t.Fatalf("event=%+v", created)
	}
	editorEvents := outboxRows(t, f, notification.UserChannel(editor))
	if len(editorEvents) != 1 {
		t.Fatalf("editor events=%d", len(editorEvents))
	}
	var notice apigen.NotificationCreatedEvent
	if err := json.Unmarshal(editorEvents[0].Payload, &notice); err != nil {
		t.Fatal(err)
	}
	if notice.Type != apigen.NotificationCreated || notice.Notification.Kind != apigen.NotificationKindMention || notice.Notification.ThreadId == nil || *notice.Notification.ThreadId != thread.Id || notice.Notification.CommentId == nil || *notice.Notification.CommentId != first.Id || notice.Notification.ActorId == nil || *notice.Notification.ActorId != owner {
		t.Fatalf("notice=%+v", notice)
	}
	clearOutbox(t, f)

	reply := f.createComment(thread.Id, editor, fmt.Sprintf("@[Commenter](user:%s) reply", commenter))
	byUser := map[uuid.UUID]noticeRow{}
	for _, row := range notificationsFor(t, f, boardID) {
		if row.CommentID == reply.Id {
			byUser[row.UserID] = row
		}
	}
	if len(byUser) != 2 {
		t.Fatalf("reply notifications=%+v", byUser)
	}
	if byUser[commenter].Kind != notification.KindMention || byUser[owner].Kind != notification.KindReply {
		t.Fatalf("reply rows=%+v", byUser)
	}
	if byUser[commenter].CommentID != reply.Id || byUser[owner].CommentID != reply.Id {
		t.Fatalf("comment ids=%+v", byUser)
	}
	clearOutbox(t, f)

	third := f.createComment(thread.Id, owner, fmt.Sprintf("@[Editor](user:%s) again", editor))
	var last []noticeRow
	for _, row := range notificationsFor(t, f, boardID) {
		if row.CommentID == third.Id {
			last = append(last, row)
		}
	}
	if len(last) != 1 || last[0].UserID != editor || last[0].Kind != notification.KindMention {
		t.Fatalf("mention precedence=%+v", last)
	}
	if got := len(outboxRows(t, f, notification.UserChannel(editor))); got != 1 {
		t.Fatalf("editor events=%d", got)
	}
	clearOutbox(t, f)

	if _, err := f.pool.Exec(t.Context(), "DELETE FROM board_members WHERE board_id = $1 AND user_id = $2", boardID, editor); err != nil {
		t.Fatal(err)
	}
	afterRemoval := f.createComment(thread.Id, commenter, "after removal")
	var replyRecipients []uuid.UUID
	for _, row := range notificationsFor(t, f, boardID) {
		if row.CommentID == afterRemoval.Id {
			replyRecipients = append(replyRecipients, row.UserID)
		}
	}
	if !slices.Equal(replyRecipients, []uuid.UUID{owner}) {
		t.Fatalf("reply recipients after removal=%v", replyRecipients)
	}
	if got := len(outboxRows(t, f, notification.UserChannel(editor))); got != 0 {
		t.Fatalf("removed participant events=%d", got)
	}
}

func TestResolveUpdateDeleteAndListing(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	editor := f.user("editor")
	commenter := f.user("commenter")
	viewer := f.user("viewer")
	boardID := f.board(owner, map[uuid.UUID]string{editor: "editor", commenter: "commenter", viewer: "viewer"})
	objectA := "obj-a"
	objectB := "obj-b"
	threadA := f.createThread(boardID, commenter, apigen.ThreadInput{ObjectId: &objectA, AnchorX: 1, AnchorY: 2, Body: "first thread"})
	threadB := f.createThread(boardID, editor, apigen.ThreadInput{ObjectId: &objectB, AnchorX: 3, AnchorY: 4, Body: "second thread"})
	threadC := f.createThread(boardID, owner, apigen.ThreadInput{AnchorX: 5, AnchorY: 6, Body: "third thread"})
	clearOutbox(t, f)

	response, err := f.comments.UpdateThread(as(t.Context(), commenter), apigen.UpdateThreadRequestObject{ThreadId: threadA.Id, Body: &apigen.ThreadPatch{Resolved: true}})
	if err != nil {
		t.Fatal(err)
	}
	resolved := apigen.Thread(response.(apigen.UpdateThread200JSONResponse))
	if resolved.ResolvedAt == nil {
		t.Fatal("resolved_at is nil")
	}
	events := outboxRows(t, f, fmt.Sprintf("mirro:board:%s:events", boardID))
	if len(events) != 1 {
		t.Fatalf("resolve events=%d", len(events))
	}
	var threadEvent apigen.ThreadUpdatedEvent
	if err = json.Unmarshal(events[0].Payload, &threadEvent); err != nil {
		t.Fatal(err)
	}
	if threadEvent.Type != apigen.ThreadUpdated || threadEvent.ThreadId != threadA.Id {
		t.Fatalf("thread event=%+v", threadEvent)
	}
	clearOutbox(t, f)

	commentID := threadA.Comments[0].Id
	updatedResponse, err := f.comments.UpdateComment(as(t.Context(), commenter), apigen.UpdateCommentRequestObject{CommentId: commentID, Body: &apigen.CommentInput{Body: "edited body"}})
	if err != nil {
		t.Fatal(err)
	}
	updated := apigen.Comment(updatedResponse.(apigen.UpdateComment200JSONResponse))
	if updated.Body != "edited body" || updated.EditedAt == nil {
		t.Fatalf("updated=%+v", updated)
	}
	events = outboxRows(t, f, fmt.Sprintf("mirro:board:%s:events", boardID))
	if len(events) != 1 {
		t.Fatalf("update events=%d", len(events))
	}
	var updatedEvent apigen.CommentUpdatedEvent
	if err = json.Unmarshal(events[0].Payload, &updatedEvent); err != nil {
		t.Fatal(err)
	}
	if updatedEvent.Type != apigen.CommentUpdated || updatedEvent.CommentId != commentID {
		t.Fatalf("updated event=%+v", updatedEvent)
	}
	clearOutbox(t, f)

	_, err = f.comments.UpdateComment(as(t.Context(), owner), apigen.UpdateCommentRequestObject{CommentId: commentID, Body: &apigen.CommentInput{Body: "moderated"}})
	expectCode(t, "non-author update", err, "forbidden")
	_, err = f.comments.DeleteComment(as(t.Context(), owner), apigen.DeleteCommentRequestObject{CommentId: commentID})
	expectCode(t, "non-author delete", err, "forbidden")
	if _, err = f.comments.DeleteComment(as(t.Context(), commenter), apigen.DeleteCommentRequestObject{CommentId: commentID}); err != nil {
		t.Fatal(err)
	}
	if _, err = f.comments.DeleteComment(as(t.Context(), commenter), apigen.DeleteCommentRequestObject{CommentId: commentID}); err != nil {
		t.Fatal(err)
	}
	events = outboxRows(t, f, fmt.Sprintf("mirro:board:%s:events", boardID))
	if len(events) != 1 {
		t.Fatalf("delete events=%d", len(events))
	}
	var deletedEvent apigen.CommentDeletedEvent
	if err = json.Unmarshal(events[0].Payload, &deletedEvent); err != nil {
		t.Fatal(err)
	}
	if deletedEvent.Type != apigen.CommentDeleted || deletedEvent.CommentId != commentID {
		t.Fatalf("deleted event=%+v", deletedEvent)
	}

	list, err := f.comments.ListThreads(as(t.Context(), viewer), apigen.ListThreadsRequestObject{BoardId: boardID, Params: apigen.ListThreadsParams{Limit: new(2)}})
	if err != nil {
		t.Fatal(err)
	}
	page := apigen.ThreadList(list.(apigen.ListThreads200JSONResponse))
	if len(page.Items) != 2 || page.NextCursor == nil {
		t.Fatalf("page=%+v", page)
	}
	second, err := f.comments.ListThreads(as(t.Context(), viewer), apigen.ListThreadsRequestObject{BoardId: boardID, Params: apigen.ListThreadsParams{Limit: new(2), Cursor: page.NextCursor}})
	if err != nil {
		t.Fatal(err)
	}
	nextPage := apigen.ThreadList(second.(apigen.ListThreads200JSONResponse))
	if len(nextPage.Items) != 1 || nextPage.NextCursor != nil {
		t.Fatalf("next page=%+v", nextPage)
	}
	seen := map[uuid.UUID]bool{}
	for _, item := range append(page.Items, nextPage.Items...) {
		if seen[item.Id] {
			t.Fatalf("duplicate thread %s", item.Id)
		}
		seen[item.Id] = true
	}
	if !seen[threadA.Id] || !seen[threadB.Id] || !seen[threadC.Id] {
		t.Fatalf("threads missing: %v", seen)
	}
	if len(seen) != 3 {
		t.Fatalf("thread count=%d", len(seen))
	}
	filtered, err := f.comments.ListThreads(as(t.Context(), viewer), apigen.ListThreadsRequestObject{BoardId: boardID, Params: apigen.ListThreadsParams{ObjectId: &objectA}})
	if err != nil {
		t.Fatal(err)
	}
	byObject := apigen.ThreadList(filtered.(apigen.ListThreads200JSONResponse))
	if len(byObject.Items) != 1 || byObject.Items[0].Id != threadA.Id || len(byObject.Items[0].Comments) != 1 || byObject.Items[0].Comments[0].DeletedAt == nil {
		t.Fatalf("object filter=%+v", byObject.Items)
	}
	if deleted := byObject.Items[0].Comments[0]; deleted.Body != "" || len(deleted.Mentions) != 0 {
		t.Fatalf("deleted comment kept body=%q mentions=%v", deleted.Body, deleted.Mentions)
	}
	var storedBody string
	if err = f.pool.QueryRow(t.Context(), "SELECT body FROM comments WHERE id = $1", commentID).Scan(&storedBody); err != nil || storedBody != "" {
		t.Fatalf("stored body=%q err=%v", storedBody, err)
	}
	openOnly, err := f.comments.ListThreads(as(t.Context(), viewer), apigen.ListThreadsRequestObject{BoardId: boardID, Params: apigen.ListThreadsParams{Resolved: new(false)}})
	if err != nil {
		t.Fatal(err)
	}
	openList := apigen.ThreadList(openOnly.(apigen.ListThreads200JSONResponse))
	if len(openList.Items) != 2 {
		t.Fatalf("open filter=%d", len(openList.Items))
	}
}

func TestCommentRoles(t *testing.T) {
	for _, roleName := range []string{"owner", "editor", "commenter", "viewer", "outsider"} {
		t.Run(roleName, func(t *testing.T) {
			f := newFixture(t)
			owner := f.user("owner")
			editor := f.user("editor")
			commenter := f.user("commenter")
			viewer := f.user("viewer")
			outsider := f.user("outsider")
			boardID := f.board(owner, map[uuid.UUID]string{editor: "editor", commenter: "commenter", viewer: "viewer"})
			actor := map[string]uuid.UUID{"owner": owner, "editor": editor, "commenter": commenter, "viewer": viewer, "outsider": outsider}[roleName]
			member := roleName != "outsider"
			canComment := roleName == "owner" || roleName == "editor" || roleName == "commenter"
			ctx := as(t.Context(), actor)

			_, err := f.comments.ListThreads(ctx, apigen.ListThreadsRequestObject{BoardId: boardID})
			expectCode(t, "list threads", err, map[bool]string{true: "", false: "board_not_found"}[member])

			_, err = f.comments.CreateThread(ctx, apigen.CreateThreadRequestObject{BoardId: boardID, Body: &apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: "hello"}})
			wantCreate := ""
			if !member {
				wantCreate = "board_not_found"
			} else if !canComment {
				wantCreate = "forbidden"
			}
			expectCode(t, "create thread", err, wantCreate)

			if canComment {
				thread := f.createThread(boardID, actor, apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: "mine"})
				own := f.createComment(thread.Id, actor, "reply mine")
				_, err = f.comments.UpdateThread(ctx, apigen.UpdateThreadRequestObject{ThreadId: thread.Id, Body: &apigen.ThreadPatch{Resolved: true}})
				expectCode(t, "resolve thread", err, "")
				_, err = f.comments.UpdateComment(ctx, apigen.UpdateCommentRequestObject{CommentId: own.Id, Body: &apigen.CommentInput{Body: "edited"}})
				expectCode(t, "edit own comment", err, "")
				_, err = f.comments.DeleteComment(ctx, apigen.DeleteCommentRequestObject{CommentId: own.Id})
				expectCode(t, "delete own comment", err, "")
				_, err = f.comments.UpdateComment(ctx, apigen.UpdateCommentRequestObject{CommentId: thread.Comments[0].Id, Body: &apigen.CommentInput{Body: "edited"}})
				expectCode(t, "edit own first comment", err, "")
			} else if member {
				existing := f.createThread(boardID, owner, apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: "owner thread"})
				_, err = f.comments.UpdateThread(ctx, apigen.UpdateThreadRequestObject{ThreadId: existing.Id, Body: &apigen.ThreadPatch{Resolved: true}})
				expectCode(t, "viewer resolve", err, "forbidden")
				_, err = f.comments.CreateComment(ctx, apigen.CreateCommentRequestObject{ThreadId: existing.Id, Body: &apigen.CommentInput{Body: "viewer reply"}})
				expectCode(t, "viewer comment", err, "forbidden")
				_, err = f.comments.UpdateComment(ctx, apigen.UpdateCommentRequestObject{CommentId: existing.Comments[0].Id, Body: &apigen.CommentInput{Body: "viewer edit"}})
				expectCode(t, "viewer edit", err, "forbidden")
				_, err = f.comments.DeleteComment(ctx, apigen.DeleteCommentRequestObject{CommentId: existing.Comments[0].Id})
				expectCode(t, "viewer delete", err, "forbidden")
			} else {
				existing := f.createThread(boardID, owner, apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: "owner thread"})
				_, err = f.comments.DeleteComment(ctx, apigen.DeleteCommentRequestObject{CommentId: existing.Comments[0].Id})
				expectCode(t, "outsider delete", err, "board_not_found")
			}

			if roleName == "commenter" {
				_, err = f.authorizer.Authorize(t.Context(), commenter, boardID, authz.BoardEdit)
				expectCode(t, "commenter board edit", err, "forbidden")
				_, err = f.authorizer.Authorize(t.Context(), commenter, boardID, authz.CommentWrite)
				expectCode(t, "commenter comment write", err, "")
			}
		})
	}
}

func TestNotificationListAndRead(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	editor := f.user("editor")
	outsider := f.user("outsider")
	boardID := f.board(owner, map[uuid.UUID]string{editor: "editor"})
	thread := f.createThread(boardID, owner, apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: fmt.Sprintf("@[Editor](user:%s) one", editor)})
	f.createComment(thread.Id, owner, fmt.Sprintf("@[Editor](user:%s) two", editor))
	ctx := as(t.Context(), editor)
	response, err := f.notices.ListNotifications(ctx, apigen.ListNotificationsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	list := apigen.NotificationList(response.(apigen.ListNotifications200JSONResponse))
	if len(list.Items) != 2 || list.NextCursor != nil {
		t.Fatalf("list=%+v", list)
	}
	if list.Items[0].Kind != apigen.NotificationKindMention || list.Items[0].ReadAt != nil || list.Items[0].ActorId == nil || *list.Items[0].ActorId != owner {
		t.Fatalf("newest=%+v", list.Items[0])
	}
	if list.Items[0].CreatedAt.Before(list.Items[1].CreatedAt) {
		t.Fatalf("not newest first: %v %v", list.Items[0].CreatedAt, list.Items[1].CreatedAt)
	}
	paged, err := f.notices.ListNotifications(ctx, apigen.ListNotificationsRequestObject{Params: apigen.ListNotificationsParams{Limit: new(1)}})
	if err != nil {
		t.Fatal(err)
	}
	page := apigen.NotificationList(paged.(apigen.ListNotifications200JSONResponse))
	if len(page.Items) != 1 || page.NextCursor == nil {
		t.Fatalf("page=%+v", page)
	}
	other, err := f.notices.ListNotifications(as(t.Context(), outsider), apigen.ListNotificationsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	if got := len(apigen.NotificationList(other.(apigen.ListNotifications200JSONResponse)).Items); got != 0 {
		t.Fatalf("outsider notifications=%d", got)
	}
	firstID := list.Items[0].Id
	if _, err = f.notices.ReadNotifications(ctx, apigen.ReadNotificationsRequestObject{Body: &apigen.ReadNotificationsInput{Ids: []uuid.UUID{firstID}}}); err != nil {
		t.Fatal(err)
	}
	unread, err := f.notices.ListNotifications(ctx, apigen.ListNotificationsRequestObject{Params: apigen.ListNotificationsParams{Unread: new(true)}})
	if err != nil {
		t.Fatal(err)
	}
	unreadList := apigen.NotificationList(unread.(apigen.ListNotifications200JSONResponse))
	if len(unreadList.Items) != 1 || unreadList.Items[0].Id == firstID {
		t.Fatalf("unread=%+v", unreadList)
	}
	all, err := f.notices.ListNotifications(ctx, apigen.ListNotificationsRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	allList := apigen.NotificationList(all.(apigen.ListNotifications200JSONResponse))
	var marked apigen.Notification
	for _, item := range allList.Items {
		if item.Id == firstID {
			marked = item
		}
	}
	if len(allList.Items) != 2 || marked.ReadAt == nil {
		t.Fatalf("all=%+v", allList)
	}
	if _, err = f.notices.ReadNotifications(as(t.Context(), outsider), apigen.ReadNotificationsRequestObject{Body: &apigen.ReadNotificationsInput{Ids: []uuid.UUID{unreadList.Items[0].Id}}}); err != nil {
		t.Fatal(err)
	}
	stillUnread, err := f.notices.ListNotifications(ctx, apigen.ListNotificationsRequestObject{Params: apigen.ListNotificationsParams{Unread: new(true)}})
	if err != nil {
		t.Fatal(err)
	}
	if got := len(apigen.NotificationList(stillUnread.(apigen.ListNotifications200JSONResponse)).Items); got != 1 {
		t.Fatalf("outsider marked another user's notification: %d", got)
	}
}

func TestNotificationDeliveredOverValkey(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	editor := f.user("editor")
	boardID := f.board(owner, map[uuid.UUID]string{editor: "editor"})
	client, err := platformvalkey.Open(suite.ValkeyURL)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	relay := outbox.NewRelay(f.pool, client, slog.New(slog.DiscardHandler), nil)
	runCtx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() { _ = relay.Run(runCtx) }()

	channel := notification.UserChannel(editor)
	messages := make(chan string, 16)
	subCtx, subCancel := context.WithCancel(runCtx)
	defer subCancel()
	go func() {
		_ = client.Receive(subCtx, client.B().Subscribe().Channel(channel).Build(), func(msg vk.PubSubMessage) {
			messages <- msg.Message
		})
	}()
	warmup := "warmup-" + uuid.NewString()
	ready := false
	for deadline := time.Now().Add(3 * time.Second); time.Now().Before(deadline); {
		if err = client.Publish(t.Context(), channel, []byte(warmup)); err != nil {
			t.Fatal(err)
		}
		select {
		case msg := <-messages:
			if msg == warmup {
				ready = true
			}
		case <-time.After(20 * time.Millisecond):
		}
		if ready {
			break
		}
	}
	if !ready {
		t.Fatal("subscriber not ready")
	}
	f.createThread(boardID, owner, apigen.ThreadInput{AnchorX: 1, AnchorY: 1, Body: fmt.Sprintf("@[Editor](user:%s) notify", editor)})
	select {
	case msg := <-messages:
		var event apigen.NotificationCreatedEvent
		if err = json.Unmarshal([]byte(msg), &event); err != nil {
			t.Fatal(err)
		}
		if event.Type != apigen.NotificationCreated || event.Notification.Kind != apigen.NotificationKindMention || event.Notification.BoardId != boardID {
			t.Fatalf("event=%+v", event)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("notification not delivered on user channel")
	}
}

func TestInternalThreadMethods(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	system := f.systemUser("mirro-ai")
	boardID := f.board(owner, nil)
	clearOutbox(t, f)
	body := fmt.Sprintf("AI finding for @[Owner](user:%s)", owner)
	thread, err := f.commentSvc.CreateInternalThread(t.Context(), boardID, system, apigen.ThreadInput{AnchorX: 4, AnchorY: 5, Body: body})
	if err != nil {
		t.Fatal(err)
	}
	if thread.CreatedBy != system || len(thread.Comments) != 1 || thread.Comments[0].AuthorId != system {
		t.Fatalf("thread=%+v", thread)
	}
	if got := thread.Comments[0]; got.Body != "AI finding for @Owner" || len(got.Mentions) != 0 {
		t.Fatalf("AI comment body=%q mentions=%v", got.Body, got.Mentions)
	}
	if rows := notificationsFor(t, f, boardID); len(rows) != 0 {
		t.Fatalf("notifications=%+v", rows)
	}
	if err = f.commentSvc.DeleteInternalThread(t.Context(), thread.Id); err != nil {
		t.Fatal(err)
	}
	if err = f.commentSvc.DeleteInternalThread(t.Context(), thread.Id); !isCode(err, "thread_not_found") {
		t.Fatalf("second delete err=%v", err)
	}
	events := outboxRows(t, f, fmt.Sprintf("mirro:board:%s:events", boardID))
	if len(events) != 2 {
		t.Fatalf("events=%d", len(events))
	}
	var deletedThread apigen.ThreadUpdatedEvent
	if err = json.Unmarshal(events[1].Payload, &deletedThread); err != nil {
		t.Fatal(err)
	}
	if deletedThread.Type != apigen.ThreadUpdated || deletedThread.ThreadId != thread.Id {
		t.Fatalf("event=%+v", deletedThread)
	}
}
