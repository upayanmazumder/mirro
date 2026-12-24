package httpapi

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type Workspace interface {
	ListWorkspaces(context.Context, apigen.ListWorkspacesRequestObject) (apigen.ListWorkspacesResponseObject, error)
	CreateWorkspace(context.Context, apigen.CreateWorkspaceRequestObject) (apigen.CreateWorkspaceResponseObject, error)
	GetWorkspace(context.Context, apigen.GetWorkspaceRequestObject) (apigen.GetWorkspaceResponseObject, error)
	UpdateWorkspace(context.Context, apigen.UpdateWorkspaceRequestObject) (apigen.UpdateWorkspaceResponseObject, error)
	DeleteWorkspace(context.Context, apigen.DeleteWorkspaceRequestObject) (apigen.DeleteWorkspaceResponseObject, error)
	ListWorkspaceMembers(context.Context, apigen.ListWorkspaceMembersRequestObject) (apigen.ListWorkspaceMembersResponseObject, error)
	AddWorkspaceMember(context.Context, apigen.AddWorkspaceMemberRequestObject) (apigen.AddWorkspaceMemberResponseObject, error)
	SetWorkspaceMember(context.Context, apigen.SetWorkspaceMemberRequestObject) (apigen.SetWorkspaceMemberResponseObject, error)
	RemoveWorkspaceMember(context.Context, apigen.RemoveWorkspaceMemberRequestObject) (apigen.RemoveWorkspaceMemberResponseObject, error)
}

type ShareLink interface {
	ListShareLinks(context.Context, apigen.ListShareLinksRequestObject) (apigen.ListShareLinksResponseObject, error)
	CreateShareLink(context.Context, apigen.CreateShareLinkRequestObject) (apigen.CreateShareLinkResponseObject, error)
	RevokeShareLink(context.Context, apigen.RevokeShareLinkRequestObject) (apigen.RevokeShareLinkResponseObject, error)
	AcceptShareLink(context.Context, apigen.AcceptShareLinkRequestObject) (apigen.AcceptShareLinkResponseObject, error)
}

type Version interface {
	GetVersionObjects(context.Context, apigen.GetVersionObjectsRequestObject) (apigen.GetVersionObjectsResponseObject, error)
	ListVersions(context.Context, apigen.ListVersionsRequestObject) (apigen.ListVersionsResponseObject, error)
	SaveVersion(context.Context, apigen.SaveVersionRequestObject) (apigen.SaveVersionResponseObject, error)
	RestoreVersion(context.Context, apigen.RestoreVersionRequestObject) (apigen.RestoreVersionResponseObject, error)
}

type Board interface {
	PutBoardPreview(context.Context, apigen.PutBoardPreviewRequestObject) (apigen.PutBoardPreviewResponseObject, error)
	GetBoardPreview(context.Context, apigen.GetBoardPreviewRequestObject) (apigen.GetBoardPreviewResponseObject, error)
	RestoreBoard(context.Context, apigen.RestoreBoardRequestObject) (apigen.RestoreBoardResponseObject, error)
	ListTemplates(context.Context, apigen.ListTemplatesRequestObject) (apigen.ListTemplatesResponseObject, error)
	ListBoards(context.Context, apigen.ListBoardsRequestObject) (apigen.ListBoardsResponseObject, error)
	CreateBoard(context.Context, apigen.CreateBoardRequestObject) (apigen.CreateBoardResponseObject, error)
	GetBoard(context.Context, apigen.GetBoardRequestObject) (apigen.GetBoardResponseObject, error)
	UpdateBoard(context.Context, apigen.UpdateBoardRequestObject) (apigen.UpdateBoardResponseObject, error)
	DeleteBoard(context.Context, apigen.DeleteBoardRequestObject) (apigen.DeleteBoardResponseObject, error)
	ListBoardMembers(context.Context, apigen.ListBoardMembersRequestObject) (apigen.ListBoardMembersResponseObject, error)
	SetBoardMember(context.Context, apigen.SetBoardMemberRequestObject) (apigen.SetBoardMemberResponseObject, error)
	RemoveBoardMember(context.Context, apigen.RemoveBoardMemberRequestObject) (apigen.RemoveBoardMemberResponseObject, error)
}

type Object interface {
	ListBoardObjects(context.Context, apigen.ListBoardObjectsRequestObject) (apigen.ListBoardObjectsResponseObject, error)
	CreateBoardObject(context.Context, apigen.CreateBoardObjectRequestObject) (apigen.CreateBoardObjectResponseObject, error)
	UpdateBoardObject(context.Context, apigen.UpdateBoardObjectRequestObject) (apigen.UpdateBoardObjectResponseObject, error)
	DeleteBoardObject(context.Context, apigen.DeleteBoardObjectRequestObject) (apigen.DeleteBoardObjectResponseObject, error)
}

type Realtime interface {
	CreateBoardRealtimeTicket(context.Context, apigen.CreateBoardRealtimeTicketRequestObject) (apigen.CreateBoardRealtimeTicketResponseObject, error)
	CreateNotificationRealtimeTicket(context.Context, apigen.CreateNotificationRealtimeTicketRequestObject) (apigen.CreateNotificationRealtimeTicketResponseObject, error)
}

type AIJob interface {
	GetAiJob(context.Context, apigen.GetAiJobRequestObject) (apigen.GetAiJobResponseObject, error)
	ListAiJobs(context.Context, apigen.ListAiJobsRequestObject) (apigen.ListAiJobsResponseObject, error)
	CreateAiJob(context.Context, apigen.CreateAiJobRequestObject) (apigen.CreateAiJobResponseObject, error)
	CancelAiJob(context.Context, apigen.CancelAiJobRequestObject) (apigen.CancelAiJobResponseObject, error)
	RevertAiJob(context.Context, apigen.RevertAiJobRequestObject) (apigen.RevertAiJobResponseObject, error)
}

type Eval interface {
	CreateEvalSession(context.Context, apigen.CreateEvalSessionRequestObject) (apigen.CreateEvalSessionResponseObject, error)
}

type Comment interface {
	AddCommentReaction(context.Context, apigen.AddCommentReactionRequestObject) (apigen.AddCommentReactionResponseObject, error)
	RemoveCommentReaction(context.Context, apigen.RemoveCommentReactionRequestObject) (apigen.RemoveCommentReactionResponseObject, error)
	ListThreads(context.Context, apigen.ListThreadsRequestObject) (apigen.ListThreadsResponseObject, error)
	CreateThread(context.Context, apigen.CreateThreadRequestObject) (apigen.CreateThreadResponseObject, error)
	UpdateThread(context.Context, apigen.UpdateThreadRequestObject) (apigen.UpdateThreadResponseObject, error)
	CreateComment(context.Context, apigen.CreateCommentRequestObject) (apigen.CreateCommentResponseObject, error)
	UpdateComment(context.Context, apigen.UpdateCommentRequestObject) (apigen.UpdateCommentResponseObject, error)
	DeleteComment(context.Context, apigen.DeleteCommentRequestObject) (apigen.DeleteCommentResponseObject, error)
}

type Notification interface {
	ListNotifications(context.Context, apigen.ListNotificationsRequestObject) (apigen.ListNotificationsResponseObject, error)
	ReadNotifications(context.Context, apigen.ReadNotificationsRequestObject) (apigen.ReadNotificationsResponseObject, error)
}

type Push interface {
	GetPushConfig(context.Context, apigen.GetPushConfigRequestObject) (apigen.GetPushConfigResponseObject, error)
	SubscribePush(context.Context, apigen.SubscribePushRequestObject) (apigen.SubscribePushResponseObject, error)
	UnsubscribePush(context.Context, apigen.UnsubscribePushRequestObject) (apigen.UnsubscribePushResponseObject, error)
}
