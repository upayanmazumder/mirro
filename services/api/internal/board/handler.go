package board

import (
	"context"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/member"
)

type Authorizer interface {
	Authorize(ctx context.Context, userID, boardID uuid.UUID, capability authz.Capability) (authz.Role, error)
	AuthorizeWorkspace(ctx context.Context, userID, workspaceID uuid.UUID, capability authz.Capability) (authz.Role, error)
}

type Handler struct {
	service *Service
	members *member.Service
	authz   Authorizer
}

func NewHandler(service *Service, members *member.Service, authorizer Authorizer) *Handler {
	return &Handler{service: service, members: members, authz: authorizer}
}

func (h *Handler) ListTemplates(ctx context.Context, _ apigen.ListTemplatesRequestObject) (apigen.ListTemplatesResponseObject, error) {
	if _, err := auth.RequireIdentity(ctx); err != nil {
		return nil, err
	}
	list, err := h.service.ListTemplates()
	if err != nil {
		return nil, err
	}
	return apigen.ListTemplates200JSONResponse(list), nil
}

func (h *Handler) ListBoards(ctx context.Context, request apigen.ListBoardsRequestObject) (apigen.ListBoardsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.BoardRead); err != nil {
		return nil, err
	}
	list, err := h.service.List(ctx, request.WorkspaceId, identity.UserID, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListBoards200JSONResponse(list), nil
}

func (h *Handler) CreateBoard(ctx context.Context, request apigen.CreateBoardRequestObject) (apigen.CreateBoardResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.BoardEdit); err != nil {
		return nil, err
	}
	created, err := h.service.Create(ctx, request.WorkspaceId, identity.UserID, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.CreateBoard201JSONResponse(created), nil
}

func (h *Handler) GetBoard(ctx context.Context, request apigen.GetBoardRequestObject) (apigen.GetBoardResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	role, err := h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead)
	if err != nil {
		return nil, err
	}
	board, err := h.service.Get(ctx, request.BoardId, role)
	if err != nil {
		return nil, err
	}
	return apigen.GetBoard200JSONResponse(board), nil
}

func (h *Handler) UpdateBoard(ctx context.Context, request apigen.UpdateBoardRequestObject) (apigen.UpdateBoardResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	role, err := h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRename)
	if err != nil {
		return nil, err
	}
	board, err := h.service.Update(ctx, request.BoardId, request.Body.Name, role)
	if err != nil {
		return nil, err
	}
	return apigen.UpdateBoard200JSONResponse(board), nil
}

func (h *Handler) DeleteBoard(ctx context.Context, request apigen.DeleteBoardRequestObject) (apigen.DeleteBoardResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardDelete); err != nil {
		return nil, err
	}
	if err = h.service.Delete(ctx, request.BoardId); err != nil {
		return nil, err
	}
	return apigen.DeleteBoard204Response{}, nil
}

func (h *Handler) ListBoardMembers(ctx context.Context, request apigen.ListBoardMembersRequestObject) (apigen.ListBoardMembersResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	emails, err := h.members.CanSeeBoardMemberEmails(ctx, request.BoardId, identity.UserID)
	if err != nil {
		return nil, err
	}
	list, err := h.members.ListBoardMembers(ctx, request.BoardId, request.Params, emails)
	if err != nil {
		return nil, err
	}
	return apigen.ListBoardMembers200JSONResponse(list), nil
}

func (h *Handler) SetBoardMember(ctx context.Context, request apigen.SetBoardMemberRequestObject) (apigen.SetBoardMemberResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.MemberManage); err != nil {
		return nil, err
	}
	emails, err := h.members.CanSeeBoardMemberEmails(ctx, request.BoardId, identity.UserID)
	if err != nil {
		return nil, err
	}
	updated, err := h.members.SetBoardMember(ctx, request.BoardId, request.UserId, request.Body.Role, emails)
	if err != nil {
		return nil, err
	}
	return apigen.SetBoardMember200JSONResponse(updated), nil
}

func (h *Handler) RemoveBoardMember(ctx context.Context, request apigen.RemoveBoardMemberRequestObject) (apigen.RemoveBoardMemberResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.MemberManage); err != nil {
		return nil, err
	}
	if err = h.members.RemoveBoardMember(ctx, request.BoardId, request.UserId); err != nil {
		return nil, err
	}
	return apigen.RemoveBoardMember204Response{}, nil
}
