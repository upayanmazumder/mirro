package notification

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
)

type Handler struct{ service *Service }

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func (h *Handler) ListNotifications(ctx context.Context, request apigen.ListNotificationsRequestObject) (apigen.ListNotificationsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	list, err := h.service.List(ctx, identity.UserID, request.Params)
	if err != nil {
		return nil, err
	}
	return apigen.ListNotifications200JSONResponse(list), nil
}

func (h *Handler) ReadNotifications(ctx context.Context, request apigen.ReadNotificationsRequestObject) (apigen.ReadNotificationsResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if err = h.service.MarkRead(ctx, identity.UserID, request.Body.Ids); err != nil {
		return nil, err
	}
	return apigen.ReadNotifications204Response{}, nil
}
