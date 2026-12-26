package httpapi

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/google/uuid"
	middleware "github.com/oapi-codegen/nethttp-middleware"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen/spec"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/rawbody"
)

type (
	Pinger interface{ Ping(context.Context) error }
	Auth   interface {
		Signup(context.Context, apigen.SignupRequestObject) (apigen.SignupResponseObject, error)
		Login(context.Context, apigen.LoginRequestObject) (apigen.LoginResponseObject, error)
		Refresh(context.Context, apigen.RefreshRequestObject) (apigen.RefreshResponseObject, error)
		Logout(context.Context, apigen.LogoutRequestObject) (apigen.LogoutResponseObject, error)
		StartGithubSignIn(context.Context, apigen.StartGithubSignInRequestObject) (apigen.StartGithubSignInResponseObject, error)
		CompleteGithubSignIn(context.Context, apigen.CompleteGithubSignInRequestObject) (apigen.CompleteGithubSignInResponseObject, error)
		StartGoogleSignIn(context.Context, apigen.StartGoogleSignInRequestObject) (apigen.StartGoogleSignInResponseObject, error)
		CompleteGoogleSignIn(context.Context, apigen.CompleteGoogleSignInRequestObject) (apigen.CompleteGoogleSignInResponseObject, error)
		GetMe(context.Context, apigen.GetMeRequestObject) (apigen.GetMeResponseObject, error)
		UpdateMe(context.Context, apigen.UpdateMeRequestObject) (apigen.UpdateMeResponseObject, error)
		GetMyPreferences(context.Context, apigen.GetMyPreferencesRequestObject) (apigen.GetMyPreferencesResponseObject, error)
		PutMyPreferences(context.Context, apigen.PutMyPreferencesRequestObject) (apigen.PutMyPreferencesResponseObject, error)
		Resolve(context.Context, string) (auth.Identity, error)
	}
	Dependencies struct {
		Postgres, Valkey, Sync Pinger
		Auth                   Auth
		Workspace              Workspace
		Board                  Board
		ShareLink              ShareLink
		Version                Version
		Object                 Object
		Realtime               Realtime
		Eval                   Eval
		AIJob                  AIJob
		Comment                Comment
		Notification           Notification
		Push                   Push
		AIUserID               uuid.UUID
		Database               idempotency.Queryer
		Metrics                *obs.Metrics
	}
	Server struct {
		Auth
		Workspace
		Board
		ShareLink
		Version
		Object
		Realtime
		Eval
		AIJob
		Comment
		Notification
		Push
		dependencies Dependencies
		config       config.Config
	}
)

func init() {
	openapi3filter.RegisterBodyDecoder("image/webp", openapi3filter.FileBodyDecoder)
	openapi3filter.RegisterBodyDecoder("image/png", openapi3filter.FileBodyDecoder)
}

var publicRoutes = map[string]struct{}{
	"GET /api/health/live":          {},
	"GET /api/health/ready":         {},
	"GET /api/config":               {},
	"POST /api/auth/signup":         {},
	"POST /api/auth/login":          {},
	"POST /api/auth/refresh":        {},
	"POST /api/auth/logout":         {},
	"GET /api/auth/github/start":    {},
	"GET /api/auth/github/callback": {},
	"GET /api/auth/google/start":    {},
	"GET /api/auth/google/callback": {},
	"POST /api/eval/session":        {},
}

func New(cfg config.Config, deps Dependencies, logger *slog.Logger) (http.Handler, error) {
	document, err := openapi3.NewLoader().LoadFromData(spec.Public)
	if err != nil {
		return nil, err
	}
	server := &Server{dependencies: deps, config: cfg, Auth: deps.Auth, Workspace: deps.Workspace, Board: deps.Board, ShareLink: deps.ShareLink, Version: deps.Version, Object: deps.Object, Realtime: deps.Realtime, Eval: deps.Eval, Comment: deps.Comment, Notification: deps.Notification, Push: deps.Push, AIJob: deps.AIJob}
	requestError := func(w http.ResponseWriter, r *http.Request, err error) {
		writeError(logger, w, r, validationError(err))
	}
	responseError := func(w http.ResponseWriter, r *http.Request, err error) { writeError(logger, w, r, err) }
	strict := apigen.NewStrictHandlerWithOptions(server, []apigen.StrictMiddlewareFunc{recordOperation}, apigen.StrictHTTPServerOptions{RequestErrorHandlerFunc: requestError, ResponseErrorHandlerFunc: responseError})
	routes := apigen.HandlerWithOptions(strict, apigen.StdHTTPServerOptions{ErrorHandlerFunc: requestError})
	handler := withRequest(routes)
	if deps.Database != nil {
		handler = idempotency.NewMiddleware(deps.Database, logger, userIDFromContext, responseError).Wrap(handler)
	}
	handler = authenticate(server.Auth, logger, handler)
	validator := middleware.OapiRequestValidatorWithOptions(document, &middleware.Options{DoNotValidateServers: true, Options: openapi3filter.Options{AuthenticationFunc: func(context.Context, *openapi3filter.AuthenticationInput) error { return nil }, MultiError: true}, ErrorHandlerWithOpts: func(_ context.Context, err error, w http.ResponseWriter, r *http.Request, opts middleware.ErrorHandlerOpts) {
		if opts.StatusCode == http.StatusNotFound {
			writeError(logger, w, r, apperr.NotFound())
			return
		}
		requestError(w, r, err)
	}})
	handler = validator(handler)
	handler = captureObjectPatch(logger, handler)
	handler = bodyLimit(logger, handler)
	handler = security(cfg, logger, handler)
	handler = otelhttp.NewHandler(handler, "mirro-api")
	handler = observeHTTP(deps.Metrics, handler)
	handler = accessLog(logger, handler)
	handler = recoverPanic(logger, handler)
	handler = identify(handler)
	handler = clientAddress(cfg.ClientIPHeader, handler)
	return handler, nil
}

func (s *Server) GetConfig(_ context.Context, _ apigen.GetConfigRequestObject) (apigen.GetConfigResponseObject, error) {
	return apigen.GetConfig200JSONResponse{ApiUrl: s.config.APIPublicURL, GithubEnabled: s.config.GithubClientID != "", GoogleEnabled: s.config.GoogleClientID != "", SyncUrl: s.config.SyncPublicURL, AiUserId: s.dependencies.AIUserID}, nil
}

func withRequest(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, r.WithContext(auth.WithRequest(r.Context(), r)))
	})
}

func captureObjectPatch(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isObjectPatch(r) {
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
				writeError(logger, w, r, apperr.RequestTooLarge())
				return
			}
			writeError(logger, w, r, err)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		next.ServeHTTP(w, r.WithContext(rawbody.With(r.Context(), body)))
	})
}

func isObjectPatch(r *http.Request) bool {
	if r.Method != http.MethodPatch {
		return false
	}
	segments := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	return len(segments) == 5 && segments[0] == "api" && segments[1] == "boards" && segments[3] == "objects"
}

func authenticate(resolver Auth, logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := publicRoutes[r.Method+" "+r.URL.Path]; ok {
			next.ServeHTTP(w, r)
			return
		}
		if resolver == nil {
			writeError(logger, w, r, apperr.Unauthenticated())
			return
		}
		identity, err := resolver.Resolve(r.Context(), r.Header.Get("Authorization"))
		if err != nil {
			writeError(logger, w, r, err)
			return
		}
		next.ServeHTTP(w, r.WithContext(auth.WithIdentity(r.Context(), identity)))
	})
}

func userIDFromContext(ctx context.Context) (uuid.UUID, bool) {
	identity, ok := auth.IdentityFrom(ctx)
	return identity.UserID, ok
}
