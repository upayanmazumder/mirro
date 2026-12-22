package object_test

import (
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

func TestPathCreateAndUpdatePreservePointsLockAndStroke(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	points := []float64{0, 0, 20, 30}
	locked := true
	width := float32(3)
	body := apigen.CreateObjectInput{Type: apigen.CreateObjectInputTypePath, W: 20, H: 30, Points: &points, Locked: &locked, Style: &apigen.Style{StrokeWidth: &width}}
	_, err := f.handler.CreateBoardObject(as(t.Context(), owner), apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &body})
	if err != nil {
		t.Fatal(err)
	}
	created := f.sync.lastCall().mutations[0].GetCreate()
	if created.Type != syncpb.ObjectType_OBJECT_TYPE_PATH || len(created.Points) != 4 || created.Points[3] != 30 || !created.Locked || created.Style.Fields["strokeWidth"].GetNumberValue() != 3 {
		t.Fatalf("created=%+v", created)
	}
	f.sync.objects = []*syncpb.BoardObject{{Id: "pen", Type: syncpb.ObjectType_OBJECT_TYPE_PATH, Points: points}}
	locked = false
	patch := apigen.PatchObjectInput{Points: &points, Locked: &locked, Style: &apigen.Style{StrokeWidth: &width}}
	_, err = f.handler.UpdateBoardObject(as(t.Context(), owner), apigen.UpdateBoardObjectRequestObject{BoardId: boardID, Id: "pen", Body: &patch})
	if err != nil {
		t.Fatal(err)
	}
	fields := f.sync.lastCall().mutations[0].GetUpdate().Fields.Fields
	if fields["locked"].GetBoolValue() || fields["locked"] == nil || len(fields["points"].GetListValue().Values) != 4 || fields["points"].GetListValue().Values[3].GetNumberValue() != 30 || fields["style"].GetStructValue().Fields["strokeWidth"].GetNumberValue() != 3 {
		t.Fatalf("fields=%v", fields)
	}
}
