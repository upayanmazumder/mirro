package version_test

import (
	"encoding/json"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func TestSaveListAndFilterVersions(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	viewer := f.user("viewer")
	board := f.createBoard(owner, "History")
	f.setBoardMember(board.Id, owner, viewer, "viewer")

	first := f.saveVersion(board.Id, owner, "First")
	if first.Id == uuid.Nil || first.BoardId != board.Id || first.Name == nil || *first.Name != "First" || first.Kind != apigen.Manual || first.CreatedBy == nil || *first.CreatedBy != owner || first.ObjectCount != 0 || first.CreatedAt.IsZero() {
		t.Fatalf("saved version=%+v", first)
	}
	second := f.saveVersion(board.Id, owner, "Second")
	if len(f.syncer.saves) != 2 || f.syncer.saves[0].kind != f.syncer.saves[1].kind {
		t.Fatalf("sync calls=%+v", f.syncer.saves)
	}
	if _, err := f.pool.Exec(t.Context(), "UPDATE board_versions SET created_at = now() - interval '1 minute' WHERE id = $1", pgUUID(first.Id)); err != nil {
		t.Fatal(err)
	}

	list := f.listVersions(board.Id, viewer, apigen.ListVersionsParams{})
	if len(list.Items) != 2 || list.NextCursor != nil {
		t.Fatalf("list=%+v", list)
	}
	if list.Items[0].Id != second.Id || list.Items[1].Id != first.Id {
		t.Fatalf("order=%+v", list.Items)
	}

	limit := 1
	firstPage := f.listVersions(board.Id, viewer, apigen.ListVersionsParams{Limit: &limit})
	if len(firstPage.Items) != 1 || firstPage.Items[0].Id != second.Id || firstPage.NextCursor == nil {
		t.Fatalf("first page=%+v", firstPage)
	}
	secondPage := f.listVersions(board.Id, viewer, apigen.ListVersionsParams{Limit: &limit, Cursor: firstPage.NextCursor})
	if len(secondPage.Items) != 1 || secondPage.Items[0].Id != first.Id || secondPage.NextCursor != nil {
		t.Fatalf("second page=%+v", secondPage)
	}

	manual := apigen.Manual
	filtered := f.listVersions(board.Id, viewer, apigen.ListVersionsParams{Kind: &manual})
	if len(filtered.Items) != 2 {
		t.Fatalf("manual filter=%+v", filtered)
	}
	auto := apigen.Auto
	empty := f.listVersions(board.Id, viewer, apigen.ListVersionsParams{Kind: &auto})
	if len(empty.Items) != 0 {
		t.Fatalf("auto filter=%+v", empty)
	}

	badSort := apigen.ListVersionsParamsSort("name")
	_, err := f.version.ListVersions(as(t.Context(), owner), apigen.ListVersionsRequestObject{BoardId: board.Id, Params: apigen.ListVersionsParams{Sort: &badSort}})
	expectCode(t, "bad sort", err, "validation_error")
	badKind := apigen.VersionKind("bogus")
	_, err = f.version.ListVersions(as(t.Context(), owner), apigen.ListVersionsRequestObject{BoardId: board.Id, Params: apigen.ListVersionsParams{Kind: &badKind}})
	expectCode(t, "bad kind", err, "validation_error")
	cursor := "not-a-cursor"
	_, err = f.version.ListVersions(as(t.Context(), owner), apigen.ListVersionsRequestObject{BoardId: board.Id, Params: apigen.ListVersionsParams{Cursor: &cursor}})
	expectCode(t, "bad cursor", err, "invalid_cursor")

	_, err = f.version.SaveVersion(as(t.Context(), owner), apigen.SaveVersionRequestObject{BoardId: board.Id})
	expectCode(t, "missing body", err, "validation_error")
}

func TestRestoreVersionPublishesEvents(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	board := f.createBoard(owner, "Restore")
	saved := f.saveVersion(board.Id, owner, "Named")
	f.syncer.saveErr = nil
	f.clearOutbox()

	response, err := f.version.RestoreVersion(as(t.Context(), owner), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: saved.Id})
	if err != nil {
		t.Fatal(err)
	}
	result := apigen.RestoreResult(response.(apigen.RestoreVersion200JSONResponse))
	if result.PreRestoreVersionId == uuid.Nil || result.PreRestoreVersionId == saved.Id {
		t.Fatalf("result=%+v", result)
	}
	if f.syncer.restoreCount() != 1 {
		t.Fatalf("restore calls=%d", f.syncer.restoreCount())
	}
	call := f.syncer.restores[0]
	if call.boardID != board.Id || call.versionID != saved.Id || call.actorID != owner {
		t.Fatalf("restore call=%+v", call)
	}
	events := f.boardEvents(board.Id)
	if len(events) != 2 {
		t.Fatalf("events=%d", len(events))
	}
	var restored apigen.BoardRestoredEvent
	if err = json.Unmarshal(events[0].Payload, &restored); err != nil {
		t.Fatal(err)
	}
	if restored.Type != apigen.BoardRestored || restored.BoardId != board.Id || restored.VersionId != saved.Id {
		t.Fatalf("restored event=%+v", restored)
	}
	var created apigen.VersionCreatedEvent
	if err = json.Unmarshal(events[1].Payload, &created); err != nil {
		t.Fatal(err)
	}
	if created.Type != apigen.VersionCreated || created.BoardId != board.Id || created.VersionId != result.PreRestoreVersionId {
		t.Fatalf("version event=%+v", created)
	}
	var kind, createdBy string
	if err = f.pool.QueryRow(t.Context(), "SELECT kind, created_by::text FROM board_versions WHERE id = $1", pgUUID(result.PreRestoreVersionId)).Scan(&kind, &createdBy); err != nil {
		t.Fatal(err)
	}
	if kind != "pre_restore" || createdBy != owner.String() {
		t.Fatalf("pre_restore row kind=%s created_by=%s", kind, createdBy)
	}

	f.clearOutbox()
	f.syncer.restoreErr = apperr.VersionNotFound()
	_, err = f.version.RestoreVersion(as(t.Context(), owner), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: uuid.New()})
	expectCode(t, "missing version", err, "version_not_found")
	if len(f.boardEvents(board.Id)) != 0 {
		t.Fatal("failed restore published events")
	}
	f.syncer.restoreErr = nil

	f.syncer.saveErr = apperr.ServiceUnavailable()
	body := apigen.SaveVersionInput{Name: "Will fail"}
	_, err = f.version.SaveVersion(as(t.Context(), owner), apigen.SaveVersionRequestObject{BoardId: board.Id, Body: &body})
	expectCode(t, "save failure", err, "service_unavailable")
	if len(f.boardEvents(board.Id)) != 0 {
		t.Fatal("failed save published events")
	}
}

func TestViewerCannotRestoreAndCommenterCannotSave(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	viewer := f.user("viewer")
	commenter := f.user("commenter")
	outsider := f.user("outsider")
	board := f.createBoard(owner, "Roles")
	f.setBoardMember(board.Id, owner, viewer, "viewer")
	f.setBoardMember(board.Id, owner, commenter, "commenter")
	saved := f.saveVersion(board.Id, owner, "Named")
	savesBefore := f.syncer.saveCount()

	body := apigen.SaveVersionInput{Name: "Blocked"}
	_, err := f.version.SaveVersion(as(t.Context(), viewer), apigen.SaveVersionRequestObject{BoardId: board.Id, Body: &body})
	expectCode(t, "viewer save", err, "forbidden")
	_, err = f.version.RestoreVersion(as(t.Context(), viewer), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "viewer restore", err, "forbidden")
	if f.syncer.restoreCount() != 0 {
		t.Fatal("viewer restore reached sync")
	}
	_, err = f.version.SaveVersion(as(t.Context(), commenter), apigen.SaveVersionRequestObject{BoardId: board.Id, Body: &body})
	expectCode(t, "commenter save", err, "forbidden")
	_, err = f.version.RestoreVersion(as(t.Context(), commenter), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "commenter restore", err, "forbidden")
	if f.syncer.saveCount() != savesBefore {
		t.Fatalf("blocked saves reached sync: %d", f.syncer.saveCount())
	}

	f.listVersions(board.Id, commenter, apigen.ListVersionsParams{})
	_, err = f.version.ListVersions(as(t.Context(), outsider), apigen.ListVersionsRequestObject{BoardId: board.Id})
	expectCode(t, "outsider list", err, "board_not_found")
	_, err = f.version.SaveVersion(as(t.Context(), outsider), apigen.SaveVersionRequestObject{BoardId: board.Id, Body: &body})
	expectCode(t, "outsider save", err, "board_not_found")
	_, err = f.version.RestoreVersion(as(t.Context(), outsider), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "outsider restore", err, "board_not_found")
	_, err = f.version.RestoreVersion(as(t.Context(), owner), apigen.RestoreVersionRequestObject{BoardId: board.Id, VersionId: uuid.New()})
	expectCode(t, "missing version", err, "version_not_found")
}
