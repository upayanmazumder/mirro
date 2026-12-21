package httpapi

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type unimplemented struct{}

func (unimplemented) GetAiJob(context.Context, apigen.GetAiJobRequestObject) (apigen.GetAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CancelAiJob(context.Context, apigen.CancelAiJobRequestObject) (apigen.CancelAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) RevertAiJob(context.Context, apigen.RevertAiJobRequestObject) (apigen.RevertAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CompleteGithubSignIn(context.Context, apigen.CompleteGithubSignInRequestObject) (apigen.CompleteGithubSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) StartGithubSignIn(context.Context, apigen.StartGithubSignInRequestObject) (apigen.StartGithubSignInResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListAiJobs(context.Context, apigen.ListAiJobsRequestObject) (apigen.ListAiJobsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateAiJob(context.Context, apigen.CreateAiJobRequestObject) (apigen.CreateAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListBoardObjects(context.Context, apigen.ListBoardObjectsRequestObject) (apigen.ListBoardObjectsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateBoardObject(context.Context, apigen.CreateBoardObjectRequestObject) (apigen.CreateBoardObjectResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) DeleteBoardObject(context.Context, apigen.DeleteBoardObjectRequestObject) (apigen.DeleteBoardObjectResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) UpdateBoardObject(context.Context, apigen.UpdateBoardObjectRequestObject) (apigen.UpdateBoardObjectResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateBoardRealtimeTicket(context.Context, apigen.CreateBoardRealtimeTicketRequestObject) (apigen.CreateBoardRealtimeTicketResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListShareLinks(context.Context, apigen.ListShareLinksRequestObject) (apigen.ListShareLinksResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateShareLink(context.Context, apigen.CreateShareLinkRequestObject) (apigen.CreateShareLinkResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) RevokeShareLink(context.Context, apigen.RevokeShareLinkRequestObject) (apigen.RevokeShareLinkResponseObject, error) {
	return nil, pendingFeature{}
}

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

func (unimplemented) CreateEvalSession(context.Context, apigen.CreateEvalSessionRequestObject) (apigen.CreateEvalSessionResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListNotifications(context.Context, apigen.ListNotificationsRequestObject) (apigen.ListNotificationsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ReadNotifications(context.Context, apigen.ReadNotificationsRequestObject) (apigen.ReadNotificationsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateNotificationRealtimeTicket(context.Context, apigen.CreateNotificationRealtimeTicketRequestObject) (apigen.CreateNotificationRealtimeTicketResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) AcceptShareLink(context.Context, apigen.AcceptShareLinkRequestObject) (apigen.AcceptShareLinkResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) UpdateThread(context.Context, apigen.UpdateThreadRequestObject) (apigen.UpdateThreadResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateComment(context.Context, apigen.CreateCommentRequestObject) (apigen.CreateCommentResponseObject, error) {
	return nil, pendingFeature{}
}
