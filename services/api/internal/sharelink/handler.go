package sharelink

import (
	"context"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
)

type Authorizer interface {
	Authorize(ctx context.Context, userID, boardID uuid.UUID, capability authz.Capability) (authz.Role, error)
}

type Handler struct {
	service *Service
	authz   Authorizer
}

func NewHandler(service *Service, authorizer Authorizer) *Handler {
	return &Handler{service: service, authz: authorizer}
}

func (h *Handler) ListShareLinks(ctx context.Context, request apigen.ListShareLinksRequestObject) (apigen.ListShareLinksResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.ShareManage); err != nil {
		return nil, err
	}
	list, err := h.service.List(ctx, request.BoardId, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListShareLinks200JSONResponse(list), nil
}

func (h *Handler) CreateShareLink(ctx context.Context, request apigen.CreateShareLinkRequestObject) (apigen.CreateShareLinkResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.ShareManage); err != nil {
		return nil, err
	}
	created, err := h.service.Create(ctx, request.BoardId, identity.UserID, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.CreateShareLink201JSONResponse(created), nil
}

func (h *Handler) RevokeShareLink(ctx context.Context, request apigen.RevokeShareLinkRequestObject) (apigen.RevokeShareLinkResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.ShareManage); err != nil {
		return nil, err
	}
	if err = h.service.Revoke(ctx, request.BoardId, request.LinkId); err != nil {
		return nil, err
	}
	return apigen.RevokeShareLink204Response{}, nil
}

func (h *Handler) AcceptShareLink(ctx context.Context, request apigen.AcceptShareLinkRequestObject) (apigen.AcceptShareLinkResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	board, err := h.service.Accept(ctx, identity.UserID, request.Token)
	if err != nil {
		return nil, err
	}
	return apigen.AcceptShareLink200JSONResponse(board), nil
}
