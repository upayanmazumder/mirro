package board_test

import (
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func TestListTemplates(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	ctx := as(t.Context(), owner)
	response, err := f.board.ListTemplates(ctx, apigen.ListTemplatesRequestObject{})
	if err != nil {
		t.Fatal(err)
	}
	list := apigen.TemplateList(response.(apigen.ListTemplates200JSONResponse))
	if len(list.Items) != 2 || list.NextCursor != nil {
		t.Fatalf("list=%+v", list)
	}
	retro := list.Items[0]
	if retro.Id != apigen.TemplateIdRetro || retro.Name != "Retrospective" || len(retro.Objects) != 6 {
		t.Fatalf("retro=%+v", retro)
	}
	if first := retro.Objects[0]; first.Id != "retro-frame-0" || first.Type != apigen.BoardObjectTypeFrame || first.Parent != nil || first.Text != "Went well" {
		t.Fatalf("first=%+v", first)
	}
	if note := retro.Objects[1]; note.Id != "retro-note-0" || note.Parent == nil || *note.Parent != "retro-frame-0" {
		t.Fatalf("note=%+v", note)
	}
	journey := list.Items[1]
	if journey.Id != apigen.TemplateIdUserJourney || journey.Name != "User journey" || len(journey.Objects) != 8 {
		t.Fatalf("journey=%+v", journey)
	}
	if first := journey.Objects[0]; first.Id != "user-journey-frame-0" || first.Type != apigen.BoardObjectTypeFrame {
		t.Fatalf("journey first=%+v", first)
	}
	_, err = f.board.ListTemplates(t.Context(), apigen.ListTemplatesRequestObject{})
	expectCode(t, "unauthenticated templates", err, "unauthenticated")
}
