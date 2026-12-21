package version_test

import (
	"testing"

	"github.com/google/uuid"
	"google.golang.org/protobuf/types/known/structpb"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

func TestReadVersionObjectsAllowsEveryBoardReader(t *testing.T) {
	f := newApp(t)
	owner := f.user("owner")
	board := f.createBoard(owner, "Saved drawing")
	saved := f.saveVersion(board.Id, owner, "Before moving")
	style, err := structpb.NewStruct(map[string]any{"strokeWidth": 3.0})
	if err != nil {
		t.Fatal(err)
	}
	f.syncer.objects = []*syncpb.BoardObject{{Id: "pen", Type: syncpb.ObjectType_OBJECT_TYPE_PATH, Points: []float64{0, 0, 40, 30}, Locked: true, Style: style}}
	for _, role := range []apigen.Role{apigen.Owner, apigen.Editor, apigen.Commenter, apigen.Viewer} {
		t.Run(string(role), func(t *testing.T) {
			reader := owner
			if role != apigen.Owner {
				reader = f.user(string(role))
				f.setBoardMember(board.Id, owner, reader, role)
			}
			response, err := f.version.GetVersionObjects(as(t.Context(), reader), apigen.GetVersionObjectsRequestObject{BoardId: board.Id, VersionId: saved.Id})
			if err != nil {
				t.Fatal(err)
			}
			objects := apigen.Objects(response.(apigen.GetVersionObjects200JSONResponse)).Objects
			if len(objects) != 1 {
				t.Fatalf("objects=%+v", objects)
			}
			object := objects[0]
			if object.Type != apigen.BoardObjectTypePath || object.Points == nil || len(*object.Points) != 4 || (*object.Points)[2] != 40 || object.Locked == nil || !*object.Locked || object.Style == nil || object.Style.StrokeWidth == nil || *object.Style.StrokeWidth != 3 {
				t.Fatalf("object=%+v", object)
			}
		})
	}
	before := f.syncer.objectReads
	outsider := f.user("outsider")
	_, err = f.version.GetVersionObjects(as(t.Context(), outsider), apigen.GetVersionObjectsRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "outsider", err, "board_not_found")
	_, err = f.version.GetVersionObjects(t.Context(), apigen.GetVersionObjectsRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "anonymous", err, "unauthenticated")
	if f.syncer.objectReads != before {
		t.Fatal("unauthorized read reached sync")
	}
	_, err = f.version.GetVersionObjects(as(t.Context(), owner), apigen.GetVersionObjectsRequestObject{BoardId: board.Id, VersionId: uuid.New()})
	expectCode(t, "missing version", err, "version_not_found")
	otherBoard := f.createBoard(owner, "Another board")
	_, err = f.version.GetVersionObjects(as(t.Context(), owner), apigen.GetVersionObjectsRequestObject{BoardId: otherBoard.Id, VersionId: saved.Id})
	expectCode(t, "other board version", err, "version_not_found")
	f.syncer.objectsErr = apperr.ServiceUnavailable()
	_, err = f.version.GetVersionObjects(as(t.Context(), owner), apigen.GetVersionObjectsRequestObject{BoardId: board.Id, VersionId: saved.Id})
	expectCode(t, "sync unavailable", err, "service_unavailable")
	if f.syncer.restoreCount() != 0 {
		t.Fatal("reading a preview restored the board")
	}
}
