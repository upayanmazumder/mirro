package auth

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
)

type Provisioner interface {
	Provision(context.Context, uuid.UUID, string) error
}

type Handler struct {
	service     *Service
	provisioner Provisioner
	logger      *slog.Logger
}

func NewHandler(service *Service, provisioner Provisioner, logger *slog.Logger) *Handler {
	return &Handler{service: service, provisioner: provisioner, logger: logger}
}

func (h *Handler) provision(ctx context.Context, result SessionResult) {
	if !result.Created || h.provisioner == nil {
		return
	}
	if err := h.provisioner.Provision(ctx, result.Session.User.Id, result.Session.User.Name); err != nil {
		h.logger.ErrorContext(ctx, "provision welcome workspace", slog.Any("error", err))
	}
}

func (h *Handler) Resolve(ctx context.Context, authorization string) (Identity, error) {
	return h.service.Resolve(ctx, authorization)
}

func (h *Handler) Signup(ctx context.Context, request apigen.SignupRequestObject) (apigen.SignupResponseObject, error) {
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	meta := metaFromRequest(requestContext(ctx))
	if request.Params.IdempotencyKey != nil {
		meta.IdempotencyKey = request.Params.IdempotencyKey.String()
		body, err := json.Marshal(request.Body)
		if err != nil {
			return nil, err
		}
		meta.RequestHash = idempotency.Hash(http.MethodPost, signupPath, body)
	}
	result, err := h.service.Signup(ctx, *request.Body, meta)
	if err != nil {
		return nil, err
	}
	h.provision(ctx, result)
	var cookie *string
	if result.RefreshToken != "" {
		value := refreshCookieValue(result.RefreshToken, h.service.cfg.RefreshTokenTTL)
		cookie = &value
	}
	if result.Replayed {
		return signupResponse{body: result.Session, cookie: cookie, replayed: true}, nil
	}
	return apigen.Signup201JSONResponse{Body: result.Session, Headers: apigen.Signup201ResponseHeaders{SetCookie: cookie}}, nil
}

func (h *Handler) Login(ctx context.Context, request apigen.LoginRequestObject) (apigen.LoginResponseObject, error) {
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	result, err := h.service.Login(ctx, *request.Body, metaFromRequest(requestContext(ctx)))
	if err != nil {
		return nil, err
	}
	cookie := refreshCookieValue(result.RefreshToken, h.service.cfg.RefreshTokenTTL)
	return apigen.Login200JSONResponse{Body: result.Session, Headers: apigen.Login200ResponseHeaders{SetCookie: &cookie}}, nil
}

func (h *Handler) Refresh(ctx context.Context, _ apigen.RefreshRequestObject) (apigen.RefreshResponseObject, error) {
	r := requestContext(ctx)
	if !h.service.originAllowed(originOf(r)) {
		return nil, apperr.CsrfOriginMismatch()
	}
	token := ""
	if r != nil {
		token = refreshToken(r)
	}
	result, err := h.service.Refresh(ctx, token)
	if err != nil {
		return nil, err
	}
	var cookie *string
	if result.RefreshToken != "" {
		value := refreshCookieValue(result.RefreshToken, h.service.cfg.RefreshTokenTTL)
		cookie = &value
	}
	return apigen.Refresh200JSONResponse{Body: result.Session, Headers: apigen.Refresh200ResponseHeaders{SetCookie: cookie}}, nil
}

func (h *Handler) Logout(ctx context.Context, _ apigen.LogoutRequestObject) (apigen.LogoutResponseObject, error) {
	r := requestContext(ctx)
	if !h.service.originAllowed(originOf(r)) {
		return nil, apperr.CsrfOriginMismatch()
	}
	token := ""
	if r != nil {
		token = refreshToken(r)
	}
	if err := h.service.Logout(ctx, token); err != nil {
		return nil, err
	}
	return logoutResponse{}, nil
}

func (h *Handler) GetMe(ctx context.Context, _ apigen.GetMeRequestObject) (apigen.GetMeResponseObject, error) {
	identity, err := RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	user, err := h.service.GetMe(ctx, identity.UserID)
	if err != nil {
		return nil, err
	}
	return apigen.GetMe200JSONResponse(user), nil
}

func requestContext(ctx context.Context) *http.Request {
	r, _ := RequestFrom(ctx)
	return r
}

func originOf(r *http.Request) string {
	if r == nil {
		return ""
	}
	return r.Header.Get("Origin")
}

func metaFromRequest(r *http.Request) RequestMeta {
	if r == nil {
		return RequestMeta{}
	}
	return RequestMeta{UserAgent: r.UserAgent(), IP: ClientIP(r)}
}

func ClientIP(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		first, _, _ := strings.Cut(forwarded, ",")
		if ip := strings.TrimSpace(first); net.ParseIP(ip) != nil {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && net.ParseIP(host) != nil {
		return host
	}
	if net.ParseIP(r.RemoteAddr) != nil {
		return r.RemoteAddr
	}
	return ""
}

type signupResponse struct {
	body     apigen.Session
	cookie   *string
	replayed bool
}

func (response signupResponse) VisitSignupResponse(w http.ResponseWriter) error {
	if response.replayed {
		w.Header().Set("Idempotent-Replayed", "true")
	}
	return apigen.Signup201JSONResponse{
		Body:    response.body,
		Headers: apigen.Signup201ResponseHeaders{SetCookie: response.cookie},
	}.VisitSignupResponse(w)
}

type logoutResponse struct{}

func (logoutResponse) VisitLogoutResponse(w http.ResponseWriter) error {
	w.Header().Set("Set-Cookie", clearRefreshCookie())
	w.WriteHeader(http.StatusNoContent)
	return nil
}
