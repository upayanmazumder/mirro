package object_test

import (
	"testing"

	"google.golang.org/protobuf/types/known/structpb"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/rawbody"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

func TestCreateMutationMapping(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	align := apigen.StyleAlignCenter
	input := apigen.CreateObjectInput{
		Type:     apigen.CreateObjectInputTypeConnector,
		X:        1.5,
		Y:        2.5,
		W:        100.5,
		H:        200.5,
		Text:     "link",
		Rotation: new(float32(45)),
		Parent:   new("frame-1"),
		Style: &apigen.Style{
			Fill:     new("#ffffff"),
			Stroke:   new("#000000"),
			FontSize: new(float32(16)),
			Align:    &align,
		},
		From:                 &apigen.Endpoint{Anchor: apigen.EndpointAnchorTop, ObjectId: new("other"), X: 1, Y: 2},
		To:                   &apigen.Endpoint{Anchor: apigen.EndpointAnchorBottom, X: 3, Y: 4},
		AdditionalProperties: map[string]any{"ignored": "value"},
	}
	if _, err := f.handler.CreateBoardObject(as(t.Context(), owner), apigen.CreateBoardObjectRequestObject{BoardId: boardID, Body: &input}); err != nil {
		t.Fatal(err)
	}
	mutation := f.sync.lastCall().mutations[0]
	created := mutation.GetCreate()
	if created == nil {
		t.Fatalf("mutation=%+v", mutation)
	}
	if created.Type != syncpb.ObjectType_OBJECT_TYPE_CONNECTOR || created.X != 1.5 || created.Y != 2.5 || created.W != 100.5 || created.H != 200.5 {
		t.Fatalf("created=%+v", created)
	}
	if created.Text != "link" || created.Rotation != 45 || created.Parent == nil || *created.Parent != "frame-1" {
		t.Fatalf("created=%+v", created)
	}
	style := created.Style.GetFields()
	if style["fill"].GetStringValue() != "#ffffff" || style["stroke"].GetStringValue() != "#000000" || style["fontSize"].GetNumberValue() != 16 || style["align"].GetStringValue() != "center" {
		t.Fatalf("style=%v", style)
	}
	from := created.From
	if from == nil || from.Anchor != syncpb.Anchor_ANCHOR_TOP || from.ObjectId == nil || *from.ObjectId != "other" || from.X != 1 || from.Y != 2 {
		t.Fatalf("from=%+v", from)
	}
	to := created.To
	if to == nil || to.Anchor != syncpb.Anchor_ANCHOR_BOTTOM || to.ObjectId != nil || to.X != 3 || to.Y != 4 {
		t.Fatalf("to=%+v", to)
	}
}

func TestPatchMutationFields(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	f.sync.objects = []*syncpb.BoardObject{{Id: "obj-1", Type: syncpb.ObjectType_OBJECT_TYPE_CONNECTOR, W: 10, H: 10}}
	raw := []byte(`{"parent":null,"from":null,"to":null,"x":12.5,"text":"hi"}`)
	ctx := rawbody.With(as(t.Context(), owner), raw)
	input := apigen.PatchObjectInput{X: new(float32(12.5)), Text: new("hi")}
	if _, err := f.handler.UpdateBoardObject(ctx, apigen.UpdateBoardObjectRequestObject{BoardId: boardID, Id: "obj-1", Body: &input}); err != nil {
		t.Fatal(err)
	}
	fields := f.sync.lastCall().mutations[0].GetUpdate().Fields.GetFields()
	if fields["x"].GetNumberValue() != 12.5 || fields["text"].GetStringValue() != "hi" {
		t.Fatalf("fields=%v", fields)
	}
	for _, name := range []string{"parent", "from", "to"} {
		if _, ok := fields[name].Kind.(*structpb.Value_NullValue); !ok {
			t.Fatalf("%s=%v", name, fields[name])
		}
	}

	f.sync.reset()
	f.sync.objects = []*syncpb.BoardObject{{Id: "obj-1", Type: syncpb.ObjectType_OBJECT_TYPE_CONNECTOR, W: 10, H: 10}}
	second := apigen.PatchObjectInput{
		Parent: new("frame-1"),
		Style:  &apigen.Style{Fill: new("#ff0000"), FontSize: new(float32(14))},
		From:   &apigen.Endpoint{Anchor: apigen.EndpointAnchorTop, ObjectId: new("other"), X: 1, Y: 2},
		To:     &apigen.Endpoint{Anchor: apigen.EndpointAnchorRight, X: 3, Y: 4},
	}
	if _, err := f.handler.UpdateBoardObject(as(t.Context(), owner), apigen.UpdateBoardObjectRequestObject{BoardId: boardID, Id: "obj-1", Body: &second}); err != nil {
		t.Fatal(err)
	}
	fields = f.sync.lastCall().mutations[0].GetUpdate().Fields.GetFields()
	if fields["parent"].GetStringValue() != "frame-1" {
		t.Fatalf("parent=%v", fields["parent"])
	}
	style := fields["style"].GetStructValue().GetFields()
	if style["fill"].GetStringValue() != "#ff0000" || style["fontSize"].GetNumberValue() != 14 {
		t.Fatalf("style=%v", style)
	}
	from := fields["from"].GetStructValue().GetFields()
	if from["anchor"].GetStringValue() != "top" || from["objectId"].GetStringValue() != "other" {
		t.Fatalf("from=%v", from)
	}
	to := fields["to"].GetStructValue().GetFields()
	if _, ok := to["objectId"].Kind.(*structpb.Value_NullValue); !ok {
		t.Fatalf("to=%v", to)
	}
}

func TestListBoardObjectsMapping(t *testing.T) {
	f := newFixture(t)
	owner := f.user("owner")
	boardID := f.board(owner)
	f.sync.objects = []*syncpb.BoardObject{{
		Id:        "obj-1",
		Type:      syncpb.ObjectType_OBJECT_TYPE_STICKY,
		X:         10,
		Y:         20,
		W:         200,
		H:         120,
		Rotation:  30,
		Text:      "note",
		Z:         "a0",
		Parent:    new("frame-1"),
		CreatedBy: owner.String(),
		CreatedAt: 1700000000000,
		UpdatedAt: 1700000000001,
		Style: &structpb.Struct{Fields: map[string]*structpb.Value{
			"fill":     structpb.NewStringValue("#ffe48a"),
			"fontSize": structpb.NewNumberValue(18),
			"align":    structpb.NewStringValue("left"),
		}},
		From: &syncpb.Endpoint{Anchor: syncpb.Anchor_ANCHOR_LEFT, ObjectId: new("other"), X: 1, Y: 2},
	}}
	response, err := f.handler.ListBoardObjects(as(t.Context(), owner), apigen.ListBoardObjectsRequestObject{BoardId: boardID})
	if err != nil {
		t.Fatal(err)
	}
	objects := response.(apigen.ListBoardObjects200JSONResponse).Objects
	if len(objects) != 1 {
		t.Fatalf("objects=%v", objects)
	}
	object := objects[0]
	if object.Id != "obj-1" || object.Type != apigen.BoardObjectTypeSticky || object.X != 10 || object.Y != 20 || object.W != 200 || object.H != 120 || object.Text != "note" {
		t.Fatalf("object=%+v", object)
	}
	if object.Rotation == nil || *object.Rotation != 30 || object.Z == nil || *object.Z != "a0" || object.Parent == nil || *object.Parent != "frame-1" {
		t.Fatalf("object=%+v", object)
	}
	if object.CreatedBy == nil || *object.CreatedBy != owner || object.CreatedAt == nil || *object.CreatedAt != 1700000000000 || object.UpdatedAt == nil || *object.UpdatedAt != 1700000000001 {
		t.Fatalf("object=%+v", object)
	}
	if object.Style == nil || object.Style.Fill == nil || *object.Style.Fill != "#ffe48a" || object.Style.FontSize == nil || *object.Style.FontSize != 18 || object.Style.Align == nil || *object.Style.Align != apigen.StyleAlignLeft {
		t.Fatalf("style=%+v", object.Style)
	}
	if object.From == nil || object.From.Anchor != apigen.EndpointAnchorLeft || object.From.ObjectId == nil || *object.From.ObjectId != "other" {
		t.Fatalf("from=%+v", object.From)
	}
}
