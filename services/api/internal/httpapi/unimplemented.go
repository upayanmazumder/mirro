package httpapi

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type unimplemented struct{}

func (unimplemented) ListThreads(context.Context, apigen.ListThreadsRequestObject) (apigen.ListThreadsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateThread(context.Context, apigen.CreateThreadRequestObject) (apigen.CreateThreadResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListVersions(context.Context, apigen.ListVersionsRequestObject) (apigen.ListVersionsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) SaveVersion(context.Context, apigen.SaveVersionRequestObject) (apigen.SaveVersionResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) RestoreVersion(context.Context, apigen.RestoreVersionRequestObject) (apigen.RestoreVersionResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) DeleteComment(context.Context, apigen.DeleteCommentRequestObject) (apigen.DeleteCommentResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) UpdateComment(context.Context, apigen.UpdateCommentRequestObject) (apigen.UpdateCommentResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListNotifications(context.Context, apigen.ListNotificationsRequestObject) (apigen.ListNotificationsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ReadNotifications(context.Context, apigen.ReadNotificationsRequestObject) (apigen.ReadNotificationsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) UpdateThread(context.Context, apigen.UpdateThreadRequestObject) (apigen.UpdateThreadResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateComment(context.Context, apigen.CreateCommentRequestObject) (apigen.CreateCommentResponseObject, error) {
	return nil, pendingFeature{}
}
