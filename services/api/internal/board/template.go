package board

import (
	"encoding/json"
	"fmt"
	"sync"

	"google.golang.org/protobuf/types/known/structpb"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

type templateFile struct {
	ID      string           `json:"id"`
	Name    string           `json:"name"`
	Objects []templateObject `json:"objects"`
}

type templateObject struct {
	ID     string           `json:"id"`
	Type   string           `json:"type"`
	X      float64          `json:"x"`
	Y      float64          `json:"y"`
	W      float64          `json:"w"`
	H      float64          `json:"h"`
	Text   string           `json:"text"`
	Parent *string          `json:"parent"`
	Style  map[string]any   `json:"style,omitempty"`
	From   *syncpb.Endpoint `json:"from,omitempty"`
	To     *syncpb.Endpoint `json:"to,omitempty"`
}

var (
	templatesOnce sync.Once
	templates     map[string]templateFile
	templatesErr  error
)

func loadTemplates() (map[string]templateFile, error) {
	templatesOnce.Do(func() {
		var files []templateFile
		if err := json.Unmarshal([]byte(TemplatesJSON), &files); err != nil {
			templatesErr = err
			return
		}
		templates = make(map[string]templateFile, len(files))
		for _, file := range files {
			templates[file.ID] = file
		}
	})
	return templates, templatesErr
}

func (s *Service) ListTemplates() (apigen.TemplateList, error) {
	files, err := loadTemplates()
	if err != nil {
		return apigen.TemplateList{}, err
	}
	items := make([]apigen.Template, 0, len(files))
	for _, id := range []string{"retro", "user-journey", "welcome"} {
		file, ok := files[id]
		if !ok {
			continue
		}
		objects := make([]apigen.BoardObject, len(file.Objects))
		for i, object := range file.Objects {
			objects[i] = apigen.BoardObject{
				Id:     object.ID,
				Type:   apigen.BoardObjectType(object.Type),
				X:      float32(object.X),
				Y:      float32(object.Y),
				W:      float32(object.W),
				H:      float32(object.H),
				Text:   object.Text,
				Parent: object.Parent,
			}
		}
		items = append(items, apigen.Template{Id: apigen.TemplateId(id), Name: file.Name, Objects: objects})
	}
	return apigen.TemplateList{Items: items, NextCursor: nil}, nil
}

func templateMutations(template string) ([]*syncpb.Mutation, error) {
	files, err := loadTemplates()
	if err != nil {
		return nil, err
	}
	file, ok := files[template]
	if !ok {
		domain := apperr.ValidationError()
		domain.Fields = []apperr.FieldError{{Field: "template", Code: "invalid_enum"}}
		return nil, domain
	}
	return mutationsFromObjects(file.Objects)
}

// TemplateMutations decodes embedded board content using the catalog template format.
func TemplateMutations(data []byte) ([]*syncpb.Mutation, error) {
	var file templateFile
	if err := json.Unmarshal(data, &file); err != nil {
		return nil, err
	}
	return mutationsFromObjects(file.Objects)
}

func mutationsFromObjects(objects []templateObject) ([]*syncpb.Mutation, error) {
	mutations := make([]*syncpb.Mutation, len(objects))
	for i, object := range objects {
		kind, err := objectType(object.Type)
		if err != nil {
			return nil, err
		}
		style, err := structpb.NewStruct(object.Style)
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
			Style:  style,
			From:   object.From,
			To:     object.To,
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
	case "path":
		return syncpb.ObjectType_OBJECT_TYPE_PATH, nil
	default:
		return syncpb.ObjectType_OBJECT_TYPE_UNSPECIFIED, fmt.Errorf("unknown template object type %q", value)
	}
}
