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
