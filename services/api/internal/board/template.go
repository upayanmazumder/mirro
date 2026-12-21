package board

import (
	"encoding/json"
	"fmt"
	"sync"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

type templateFile struct {
	ID      string           `json:"id"`
	Objects []templateObject `json:"objects"`
}

type templateObject struct {
	ID     string  `json:"id"`
	Type   string  `json:"type"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	W      float64 `json:"w"`
	H      float64 `json:"h"`
	Text   string  `json:"text"`
	Parent *string `json:"parent"`
}

var (
	templatesOnce sync.Once
	templates     map[string][]templateObject
	templatesErr  error
)

func loadTemplates() (map[string][]templateObject, error) {
	templatesOnce.Do(func() {
		var files []templateFile
		if err := json.Unmarshal([]byte(TemplatesJSON), &files); err != nil {
			templatesErr = err
			return
		}
		templates = make(map[string][]templateObject, len(files))
		for _, file := range files {
			templates[file.ID] = file.Objects
		}
	})
	return templates, templatesErr
}

func templateMutations(template string) ([]*syncpb.Mutation, error) {
	files, err := loadTemplates()
	if err != nil {
		return nil, err
	}
	objects, ok := files[template]
	if !ok {
		domain := apperr.ValidationError()
		domain.Fields = []apperr.FieldError{{Field: "template", Code: "invalid_enum"}}
		return nil, domain
	}
	mutations := make([]*syncpb.Mutation, len(objects))
	for i, object := range objects {
		kind, err := objectType(object.Type)
		if err != nil {
			return nil, err
		}
		mutations[i] = &syncpb.Mutation{Operation: &syncpb.Mutation_Create{Create: &syncpb.BoardObject{
			Id:     object.ID,
			Type:   kind,
			X:      object.X,
			Y:      object.Y,
			W:      object.W,
			H:      object.H,
			Text:   object.Text,
			Parent: object.Parent,
		}}}
	}
	return mutations, nil
}

func objectType(value string) (syncpb.ObjectType, error) {
	switch value {
	case "sticky":
		return syncpb.ObjectType_OBJECT_TYPE_STICKY, nil
	case "rect":
		return syncpb.ObjectType_OBJECT_TYPE_RECT, nil
	case "ellipse":
		return syncpb.ObjectType_OBJECT_TYPE_ELLIPSE, nil
	case "text":
		return syncpb.ObjectType_OBJECT_TYPE_TEXT, nil
	case "connector":
		return syncpb.ObjectType_OBJECT_TYPE_CONNECTOR, nil
	case "frame":
		return syncpb.ObjectType_OBJECT_TYPE_FRAME, nil
	default:
		return syncpb.ObjectType_OBJECT_TYPE_UNSPECIFIED, fmt.Errorf("unknown template object type %q", value)
	}
}
