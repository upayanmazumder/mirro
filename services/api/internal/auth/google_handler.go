package auth

import (
	"context"
	"net/http"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func (h *Handler) StartGoogleSignIn(context.Context, apigen.StartGoogleSignInRequestObject) (apigen.StartGoogleSignInResponseObject, error) {
	location, stateCookie, err := h.service.GoogleStart()
	if err != nil {
		return nil, err
	}
	return oauthRedirectResponse{location: location, cookies: []string{oauthStateCookieValue(googleStateCookiePath, stateCookie)}}, nil
}

func (h *Handler) CompleteGoogleSignIn(ctx context.Context, request apigen.CompleteGoogleSignInRequestObject) (apigen.CompleteGoogleSignInResponseObject, error) {
	r := requestContext(ctx)
	stateCookie := ""
	if r != nil {
		if cookie, err := r.Cookie(oauthStateCookieName); err == nil {
			stateCookie = cookie.Value
		}
	}
	if request.Params.Error != nil && *request.Params.Error != "" {
		if err := h.service.GoogleCancel(request.Params.State, stateCookie); err != nil {
			return nil, err
		}
		return oauthRedirectResponse{
			location: h.service.loginRedirectURL(),
			cookies:  []string{clearOAuthStateCookie(googleStateCookiePath)},
		}, nil
	}
	if request.Params.Code == nil || *request.Params.Code == "" {
		return nil, apperr.ValidationError()
	}
	result, err := h.service.GoogleCallback(ctx, *request.Params.Code, request.Params.State, stateCookie, metaFromRequest(r))
	if err != nil {
		return nil, err
	}
	h.provision(ctx, result)
	refresh := refreshCookieValue(result.RefreshToken, h.service.cfg.RefreshTokenTTL)
	return oauthRedirectResponse{
		location: h.service.callbackRedirectURL(),
		cookies:  []string{clearOAuthStateCookie(googleStateCookiePath), refresh},
	}, nil
}

func (response oauthRedirectResponse) VisitStartGoogleSignInResponse(w http.ResponseWriter) error {
	return response.visit(w)
}

func (response oauthRedirectResponse) VisitCompleteGoogleSignInResponse(w http.ResponseWriter) error {
	return response.visit(w)
}
