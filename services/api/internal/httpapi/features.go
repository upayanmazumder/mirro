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

type Board interface {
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
