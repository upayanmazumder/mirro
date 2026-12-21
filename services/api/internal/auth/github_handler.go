package auth

import (
	"context"
	"net/http"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func (h *Handler) StartGithubSignIn(context.Context, apigen.StartGithubSignInRequestObject) (apigen.StartGithubSignInResponseObject, error) {
	location, stateCookie, err := h.service.GithubStart()
	if err != nil {
		return nil, err
	}
	return githubRedirectResponse{location: location, cookies: []string{oauthStateCookieValue(stateCookie)}}, nil
}

func (h *Handler) CompleteGithubSignIn(ctx context.Context, request apigen.CompleteGithubSignInRequestObject) (apigen.CompleteGithubSignInResponseObject, error) {
	r := requestContext(ctx)
	stateCookie := ""
	if r != nil {
		if cookie, err := r.Cookie(oauthStateCookieName); err == nil {
			stateCookie = cookie.Value
		}
	}
	result, err := h.service.GithubCallback(ctx, request.Params.Code, request.Params.State, stateCookie, metaFromRequest(r))
	if err != nil {
		return nil, err
	}
	h.provision(ctx, result)
	refresh := refreshCookieValue(result.RefreshToken, h.service.cfg.RefreshTokenTTL)
	return githubRedirectResponse{
		location: h.service.callbackRedirectURL(),
		cookies:  []string{clearOAuthStateCookie(), refresh},
	}, nil
}

type githubRedirectResponse struct {
	location string
	cookies  []string
}

func (response githubRedirectResponse) visit(w http.ResponseWriter) error {
	w.Header().Set("Location", response.location)
	for _, cookie := range response.cookies {
		w.Header().Add("Set-Cookie", cookie)
	}
	w.WriteHeader(http.StatusFound)
	return nil
}

func (response githubRedirectResponse) VisitStartGithubSignInResponse(w http.ResponseWriter) error {
	return response.visit(w)
}

func (response githubRedirectResponse) VisitCompleteGithubSignInResponse(w http.ResponseWriter) error {
	return response.visit(w)
}
