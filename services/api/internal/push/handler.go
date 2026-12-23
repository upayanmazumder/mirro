package push

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
)

type Handler struct{ service *Service }

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func (h *Handler) GetPushConfig(ctx context.Context, _ apigen.GetPushConfigRequestObject) (apigen.GetPushConfigResponseObject, error) {
	if _, err := auth.RequireIdentity(ctx); err != nil {
		return nil, err
	}
	return apigen.GetPushConfig200JSONResponse(h.service.Config()), nil
}

func (h *Handler) SubscribePush(ctx context.Context, request apigen.SubscribePushRequestObject) (apigen.SubscribePushResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if err = h.service.Subscribe(ctx, identity.UserID, *request.Body); err != nil {
		return nil, err
	}
	return apigen.SubscribePush204Response{}, nil
}

func (h *Handler) UnsubscribePush(ctx context.Context, request apigen.UnsubscribePushRequestObject) (apigen.UnsubscribePushResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	if err = h.service.Unsubscribe(ctx, identity.UserID, request.Body.Endpoint); err != nil {
		return nil, err
	}
	return apigen.UnsubscribePush204Response{}, nil
}
