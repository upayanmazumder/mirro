package object

import (
	"fmt"

	"github.com/google/uuid"
	"google.golang.org/protobuf/types/known/structpb"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

func typeFromProto(kind syncpb.ObjectType) (apigen.BoardObjectType, error) {
	switch kind {
	case syncpb.ObjectType_OBJECT_TYPE_STICKY:
		return apigen.BoardObjectTypeSticky, nil
	case syncpb.ObjectType_OBJECT_TYPE_RECT:
		return apigen.BoardObjectTypeRect, nil
	case syncpb.ObjectType_OBJECT_TYPE_ELLIPSE:
		return apigen.BoardObjectTypeEllipse, nil
	case syncpb.ObjectType_OBJECT_TYPE_TEXT:
		return apigen.BoardObjectTypeText, nil
	case syncpb.ObjectType_OBJECT_TYPE_CONNECTOR:
		return apigen.BoardObjectTypeConnector, nil
	case syncpb.ObjectType_OBJECT_TYPE_FRAME:
		return apigen.BoardObjectTypeFrame, nil
	case syncpb.ObjectType_OBJECT_TYPE_PATH:
		return apigen.BoardObjectTypePath, nil
	default:
		return "", fmt.Errorf("unknown object type %v", kind)
	}
}

func typeToProto(kind apigen.CreateObjectInputType) (syncpb.ObjectType, error) {
	switch kind {
	case apigen.CreateObjectInputTypeSticky:
		return syncpb.ObjectType_OBJECT_TYPE_STICKY, nil
	case apigen.CreateObjectInputTypeRect:
		return syncpb.ObjectType_OBJECT_TYPE_RECT, nil
	case apigen.CreateObjectInputTypeEllipse:
		return syncpb.ObjectType_OBJECT_TYPE_ELLIPSE, nil
	case apigen.CreateObjectInputTypeText:
		return syncpb.ObjectType_OBJECT_TYPE_TEXT, nil
	case apigen.CreateObjectInputTypeConnector:
		return syncpb.ObjectType_OBJECT_TYPE_CONNECTOR, nil
	case apigen.CreateObjectInputTypeFrame:
		return syncpb.ObjectType_OBJECT_TYPE_FRAME, nil
	case apigen.CreateObjectInputTypePath:
		return syncpb.ObjectType_OBJECT_TYPE_PATH, nil
	default:
		return syncpb.ObjectType_OBJECT_TYPE_UNSPECIFIED, fmt.Errorf("unknown object type %q", kind)
	}
}

// ObjectsFromProto converts live or saved board objects to the public contract.
func ObjectsFromProto(objects []*syncpb.BoardObject) (apigen.Objects, error) {
	items := make([]apigen.BoardObject, len(objects))
	for i, object := range objects {
		var err error
		items[i], err = boardObjectFromProto(object)
		if err != nil {
			return apigen.Objects{}, err
		}
	}
	return apigen.Objects{Objects: items}, nil
}

func boardObjectFromProto(object *syncpb.BoardObject) (apigen.BoardObject, error) {
	kind, err := typeFromProto(object.Type)
	if err != nil {
		return apigen.BoardObject{}, err
	}
	result := apigen.BoardObject{
		Id:     object.Id,
		Type:   kind,
		X:      float32(object.X),
		Y:      float32(object.Y),
		W:      float32(object.W),
		H:      float32(object.H),
		Text:   object.Text,
		Parent: object.Parent,
		Style:  styleFromProto(object.Style),
		From:   endpointFromProto(object.From),
		To:     endpointFromProto(object.To),
	}
	locked := object.Locked
	result.Locked = &locked
	if object.Type == syncpb.ObjectType_OBJECT_TYPE_PATH {
		result.Points = &object.Points
	}
	if object.Rotation != 0 {
		rotation := float32(object.Rotation)
		result.Rotation = &rotation
	}
	if object.Z != "" {
		z := object.Z
		result.Z = &z
	}
	if object.CreatedBy != "" {
		if id, parseErr := uuid.Parse(object.CreatedBy); parseErr == nil {
			result.CreatedBy = &id
		}
	}
	if object.CreatedAt != 0 {
		created := object.CreatedAt
		result.CreatedAt = &created
	}
	if object.UpdatedAt != 0 {
		updated := object.UpdatedAt
		result.UpdatedAt = &updated
	}
	return result, nil
}

func styleFromProto(style *structpb.Struct) *apigen.Style {
	if style == nil {
		return nil
	}
	result := &apigen.Style{}
	for key, value := range style.Fields {
		switch key {
		case "fill":
			if text, ok := value.Kind.(*structpb.Value_StringValue); ok {
				result.Fill = &text.StringValue
			}
		case "stroke":
			if text, ok := value.Kind.(*structpb.Value_StringValue); ok {
				result.Stroke = &text.StringValue
			}
		case "strokeWidth":
			if number, ok := value.Kind.(*structpb.Value_NumberValue); ok {
				width := float32(number.NumberValue)
				result.StrokeWidth = &width
			}
		case "fontSize":
			if number, ok := value.Kind.(*structpb.Value_NumberValue); ok {
				size := float32(number.NumberValue)
				result.FontSize = &size
			}
		case "align":
			if text, ok := value.Kind.(*structpb.Value_StringValue); ok {
				align := apigen.StyleAlign(text.StringValue)
				if align.Valid() {
					result.Align = &align
				}
			}
		}
	}
	if result.Fill == nil && result.Stroke == nil && result.StrokeWidth == nil && result.FontSize == nil && result.Align == nil {
		return nil
	}
	return result
}

func styleMap(style *apigen.Style) map[string]any {
	values := map[string]any{}
	if style.Fill != nil {
		values["fill"] = *style.Fill
	}
	if style.Stroke != nil {
		values["stroke"] = *style.Stroke
	}
	if style.StrokeWidth != nil {
		values["strokeWidth"] = float64(*style.StrokeWidth)
	}
	if style.FontSize != nil {
		values["fontSize"] = float64(*style.FontSize)
	}
	if style.Align != nil {
		values["align"] = string(*style.Align)
	}
	return values
}

func endpointFromProto(endpoint *syncpb.Endpoint) *apigen.Endpoint {
	if endpoint == nil {
		return nil
	}
	anchor := apigen.EndpointAnchorCenter
	switch endpoint.Anchor {
	case syncpb.Anchor_ANCHOR_TOP:
		anchor = apigen.EndpointAnchorTop
	case syncpb.Anchor_ANCHOR_RIGHT:
		anchor = apigen.EndpointAnchorRight
	case syncpb.Anchor_ANCHOR_BOTTOM:
		anchor = apigen.EndpointAnchorBottom
	case syncpb.Anchor_ANCHOR_LEFT:
		anchor = apigen.EndpointAnchorLeft
	case syncpb.Anchor_ANCHOR_CENTER, syncpb.Anchor_ANCHOR_UNSPECIFIED:
	}
	return &apigen.Endpoint{
		Anchor:   anchor,
		ObjectId: endpoint.ObjectId,
		X:        float32(endpoint.X),
		Y:        float32(endpoint.Y),
	}
}

func endpointToProto(endpoint *apigen.Endpoint) *syncpb.Endpoint {
	anchor := syncpb.Anchor_ANCHOR_CENTER
	switch endpoint.Anchor {
	case apigen.EndpointAnchorTop:
		anchor = syncpb.Anchor_ANCHOR_TOP
	case apigen.EndpointAnchorRight:
		anchor = syncpb.Anchor_ANCHOR_RIGHT
	case apigen.EndpointAnchorBottom:
		anchor = syncpb.Anchor_ANCHOR_BOTTOM
	case apigen.EndpointAnchorLeft:
		anchor = syncpb.Anchor_ANCHOR_LEFT
	case apigen.EndpointAnchorCenter:
	}
	return &syncpb.Endpoint{
		Anchor:   anchor,
		ObjectId: endpoint.ObjectId,
		X:        float64(endpoint.X),
		Y:        float64(endpoint.Y),
	}
}

func endpointMap(endpoint *apigen.Endpoint) map[string]any {
	var objectID any
	if endpoint.ObjectId != nil {
		objectID = *endpoint.ObjectId
	}
	return map[string]any{
		"objectId": objectID,
		"anchor":   string(endpoint.Anchor),
		"x":        float64(endpoint.X),
		"y":        float64(endpoint.Y),
	}
}
