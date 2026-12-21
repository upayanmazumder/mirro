package eval

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
)

type Handler struct{ service *Service }

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

func (h *Handler) CreateEvalSession(ctx context.Context, _ apigen.CreateEvalSessionRequestObject) (apigen.CreateEvalSessionResponseObject, error) {
	ip := ""
	if request, ok := auth.RequestFrom(ctx); ok {
		ip = auth.ClientIP(request)
	}
	session, err := h.service.Create(ctx, ip)
	if err != nil {
		return nil, err
	}
	return apigen.CreateEvalSession201JSONResponse(session), nil
}
