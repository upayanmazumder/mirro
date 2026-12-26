package workspace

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

func (h *Handler) ListWorkspaces(ctx context.Context, request apigen.ListWorkspacesRequestObject) (apigen.ListWorkspacesResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.service.List(ctx, identity.UserID, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListWorkspaces200JSONResponse(list), nil
}

func (h *Handler) CreateWorkspace(ctx context.Context, request apigen.CreateWorkspaceRequestObject) (apigen.CreateWorkspaceResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	created, err := h.service.Create(ctx, identity.UserID, request.Body.Name)
	if err != nil {
		return nil, err
	}
	return apigen.CreateWorkspace201JSONResponse(created), nil
}

func (h *Handler) GetWorkspace(ctx context.Context, request apigen.GetWorkspaceRequestObject) (apigen.GetWorkspaceResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	role, err := h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.BoardRead)
	if err != nil {
		return nil, err
	}
	workspace, err := h.service.Get(ctx, request.WorkspaceId, role)
	if err != nil {
		return nil, err
	}
	return apigen.GetWorkspace200JSONResponse(workspace), nil
}

func (h *Handler) UpdateWorkspace(ctx context.Context, request apigen.UpdateWorkspaceRequestObject) (apigen.UpdateWorkspaceResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	role, err := h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.MemberManage)
	if err != nil {
		return nil, err
	}
	workspace, err := h.service.Update(ctx, request.WorkspaceId, *request.Body, role)
	if err != nil {
		return nil, err
	}
	return apigen.UpdateWorkspace200JSONResponse(workspace), nil
}

func (h *Handler) DeleteWorkspace(ctx context.Context, request apigen.DeleteWorkspaceRequestObject) (apigen.DeleteWorkspaceResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.MemberManage); err != nil {
		return nil, err
	}
	if err = h.service.Delete(ctx, request.WorkspaceId); err != nil {
		return nil, err
	}
	return apigen.DeleteWorkspace204Response{}, nil
}

func (h *Handler) ListWorkspaceMembers(ctx context.Context, request apigen.ListWorkspaceMembersRequestObject) (apigen.ListWorkspaceMembersResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	role, err := h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.BoardRead)
	if err != nil {
		return nil, err
	}
	// Workspace viewers and commenters see members without emails.
	emails := role == authz.RoleOwner || role == authz.RoleEditor
	list, err := h.members.ListWorkspaceMembers(ctx, request.WorkspaceId, request.Params, emails)
	if err != nil {
		return nil, err
	}
	return apigen.ListWorkspaceMembers200JSONResponse(list), nil
}

func (h *Handler) AddWorkspaceMember(ctx context.Context, request apigen.AddWorkspaceMemberRequestObject) (apigen.AddWorkspaceMemberResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.MemberManage); err != nil {
		return nil, err
	}
	added, err := h.members.AddWorkspaceMember(ctx, request.WorkspaceId, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.AddWorkspaceMember201JSONResponse(added), nil
}

func (h *Handler) SetWorkspaceMember(ctx context.Context, request apigen.SetWorkspaceMemberRequestObject) (apigen.SetWorkspaceMemberResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.MemberManage); err != nil {
		return nil, err
	}
	updated, err := h.members.SetWorkspaceMember(ctx, request.WorkspaceId, request.UserId, request.Body.Role)
	if err != nil {
		return nil, err
	}
	return apigen.SetWorkspaceMember200JSONResponse(updated), nil
}

func (h *Handler) RemoveWorkspaceMember(ctx context.Context, request apigen.RemoveWorkspaceMemberRequestObject) (apigen.RemoveWorkspaceMemberResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.AuthorizeWorkspace(ctx, identity.UserID, request.WorkspaceId, authz.MemberManage); err != nil {
		return nil, err
	}
	if err = h.members.RemoveWorkspaceMember(ctx, request.WorkspaceId, request.UserId); err != nil {
		return nil, err
	}
	return apigen.RemoveWorkspaceMember204Response{}, nil
}
