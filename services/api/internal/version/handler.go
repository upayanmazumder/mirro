package version

import (
	"context"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/object"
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

func (h *Handler) ListVersions(ctx context.Context, request apigen.ListVersionsRequestObject) (apigen.ListVersionsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	list, err := h.service.List(ctx, request.BoardId, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListVersions200JSONResponse(list), nil
}

func (h *Handler) GetVersionObjects(ctx context.Context, request apigen.GetVersionObjectsRequestObject) (apigen.GetVersionObjectsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	objects, err := h.service.Objects(ctx, request.BoardId, request.VersionId)
	if err != nil {
		return nil, err
	}
	result, err := object.ObjectsFromProto(objects)
	if err != nil {
		return nil, err
	}
	return apigen.GetVersionObjects200JSONResponse(result), nil
}

func (h *Handler) SaveVersion(ctx context.Context, request apigen.SaveVersionRequestObject) (apigen.SaveVersionResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.VersionSave); err != nil {
		return nil, err
	}
	saved, err := h.service.Save(ctx, request.BoardId, identity.UserID, request.Body.Name)
	if err != nil {
		return nil, err
	}
	return apigen.SaveVersion201JSONResponse(saved), nil
}

func (h *Handler) RestoreVersion(ctx context.Context, request apigen.RestoreVersionRequestObject) (apigen.RestoreVersionResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.VersionRestore); err != nil {
		return nil, err
	}
	result, err := h.service.Restore(ctx, request.BoardId, request.VersionId, identity.UserID)
	if err != nil {
		return nil, err
	}
	return apigen.RestoreVersion200JSONResponse(result), nil
}
