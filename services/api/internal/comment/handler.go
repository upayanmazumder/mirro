package comment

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

func (h *Handler) ListThreads(ctx context.Context, request apigen.ListThreadsRequestObject) (apigen.ListThreadsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	list, err := h.service.ListThreads(ctx, request.BoardId, identity.UserID, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListThreads200JSONResponse(list), nil
}

func (h *Handler) CreateThread(ctx context.Context, request apigen.CreateThreadRequestObject) (apigen.CreateThreadResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.CommentWrite); err != nil {
		return nil, err
	}
	created, err := h.service.CreateThread(ctx, request.BoardId, identity.UserID, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.CreateThread201JSONResponse(created), nil
}

func (h *Handler) UpdateThread(ctx context.Context, request apigen.UpdateThreadRequestObject) (apigen.UpdateThreadResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	boardID, err := h.service.BoardOfThread(ctx, request.ThreadId)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, boardID, authz.CommentWrite); err != nil {
		return nil, err
	}
	updated, err := h.service.ResolveThread(ctx, request.ThreadId, boardID, identity.UserID, request.Body.Resolved)
	if err != nil {
		return nil, err
	}
	return apigen.UpdateThread200JSONResponse(updated), nil
}

func (h *Handler) CreateComment(ctx context.Context, request apigen.CreateCommentRequestObject) (apigen.CreateCommentResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	boardID, err := h.service.BoardOfThread(ctx, request.ThreadId)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, boardID, authz.CommentWrite); err != nil {
		return nil, err
	}
	created, err := h.service.CreateComment(ctx, request.ThreadId, boardID, identity.UserID, request.Body.Body)
	if err != nil {
		return nil, err
	}
	return apigen.CreateComment201JSONResponse(created), nil
}

func (h *Handler) UpdateComment(ctx context.Context, request apigen.UpdateCommentRequestObject) (apigen.UpdateCommentResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	boardID, err := h.service.BoardOfComment(ctx, request.CommentId)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, boardID, authz.CommentWrite); err != nil {
		return nil, err
	}
	updated, err := h.service.UpdateComment(ctx, request.CommentId, boardID, identity.UserID, request.Body.Body)
	if err != nil {
		return nil, err
	}
	return apigen.UpdateComment200JSONResponse(updated), nil
}

func (h *Handler) DeleteComment(ctx context.Context, request apigen.DeleteCommentRequestObject) (apigen.DeleteCommentResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	boardID, err := h.service.BoardOfComment(ctx, request.CommentId)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, boardID, authz.CommentWrite); err != nil {
		return nil, err
	}
	if err = h.service.DeleteComment(ctx, request.CommentId, boardID, identity.UserID); err != nil {
		return nil, err
	}
	return apigen.DeleteComment204Response{}, nil
}
