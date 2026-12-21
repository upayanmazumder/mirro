package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

type pendingFeature struct{}

func (pendingFeature) Error() string { return "feature handler is not installed" }
func writeError(logger *slog.Logger, w http.ResponseWriter, r *http.Request, err error) {
	var domain *apperr.Error
	if !errors.As(err, &domain) || apperr.Statuses[domain.Code] == 0 {
		domain = &apperr.Error{Code: "internal_error", Cause: err}
	}
	status := apperr.Statuses[domain.Code]
	if _, ok := errors.AsType[pendingFeature](err); ok {
		status = http.StatusNotImplemented
	}
	body := apigen.Error{}
	body.Error.Code = apigen.ErrorCode(domain.Code)
	body.Error.Message = apperr.Messages[domain.Code]
	body.Error.RequestId = requestID(r.Context())
	if len(domain.Fields) > 0 {
		fields := make([]apigen.FieldError, len(domain.Fields))
		for i, field := range domain.Fields {
			message := apperr.FieldMessages[field.Code]
			message = strings.NewReplacer("{field}", field.Field).Replace(message)
			fields[i] = apigen.FieldError{Code: apigen.FieldErrorCode(field.Code), Field: field.Field, Message: message}
		}
		body.Error.Details = &fields
	}
	if domain.Cause != nil {
		logger.ErrorContext(r.Context(), "request failed", slog.String("request_id", body.Error.RequestId), slog.Any("error", domain.Cause))
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		logger.ErrorContext(r.Context(), "write error response", slog.Any("error", err))
	}
}
