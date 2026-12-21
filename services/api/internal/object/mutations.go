package object

import (
	"bytes"
	"encoding/json"

	"google.golang.org/protobuf/types/known/structpb"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

func createMutation(input apigen.CreateObjectInput) (*syncpb.Mutation, error) {
	kind, err := typeToProto(input.Type)
	if err != nil {
		return nil, err
	}
	object := &syncpb.BoardObject{
		Type:   kind,
		X:      float64(input.X),
		Y:      float64(input.Y),
		W:      float64(input.W),
		H:      float64(input.H),
		Text:   input.Text,
		Parent: input.Parent,
	}
	if input.Locked != nil {
		object.Locked = *input.Locked
	}
	if input.Points != nil {
		object.Points = *input.Points
	}
	if input.Rotation != nil {
		object.Rotation = float64(*input.Rotation)
	}
	if input.Style != nil {
		style, err := structpb.NewStruct(styleMap(input.Style))
		if err != nil {
			return nil, err
		}
		object.Style = style
	}
	if input.From != nil {
		object.From = endpointToProto(input.From)
	}
	if input.To != nil {
		object.To = endpointToProto(input.To)
	}
	return &syncpb.Mutation{Operation: &syncpb.Mutation_Create{Create: object}}, nil
}

func updateMutation(id string, input apigen.PatchObjectInput, raw []byte) (*syncpb.Mutation, error) {
	fields, err := patchFields(input, raw)
	if err != nil {
		return nil, err
	}
	return &syncpb.Mutation{Operation: &syncpb.Mutation_Update{Update: &syncpb.UpdateMutation{Id: id, Fields: fields}}}, nil
}

func deleteMutation(id string) *syncpb.Mutation {
	return &syncpb.Mutation{Operation: &syncpb.Mutation_Delete{Delete: &syncpb.DeleteMutation{Id: id}}}
}

func patchFields(input apigen.PatchObjectInput, raw []byte) (*structpb.Struct, error) {
	values := map[string]any{}
	if input.Locked != nil {
		values["locked"] = *input.Locked
	}
	if input.Points != nil {
		points := make([]any, len(*input.Points))
		for i, point := range *input.Points {
			points[i] = point
		}
		values["points"] = points
	}
	if input.X != nil {
		values["x"] = float64(*input.X)
	}
	if input.Y != nil {
		values["y"] = float64(*input.Y)
	}
	if input.W != nil {
		values["w"] = float64(*input.W)
	}
	if input.H != nil {
		values["h"] = float64(*input.H)
	}
	if input.Text != nil {
		values["text"] = *input.Text
	}
	if input.Rotation != nil {
		values["rotation"] = float64(*input.Rotation)
	}
	if input.Style != nil {
		values["style"] = styleMap(input.Style)
	}
	var rawFields map[string]json.RawMessage
	if len(raw) > 0 && json.Unmarshal(raw, &rawFields) != nil {
		rawFields = nil
	}
	nullField := func(name string) bool {
		value, ok := rawFields[name]
		return ok && string(bytes.TrimSpace(value)) == "null"
	}
	if input.Parent != nil {
		values["parent"] = *input.Parent
	} else if nullField("parent") {
		values["parent"] = nil
	}
	if input.From != nil {
		values["from"] = endpointMap(input.From)
	} else if nullField("from") {
		values["from"] = nil
	}
	if input.To != nil {
		values["to"] = endpointMap(input.To)
	} else if nullField("to") {
		values["to"] = nil
	}
	return structpb.NewStruct(values)
}
