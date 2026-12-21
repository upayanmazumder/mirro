package httpapi

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	middleware "github.com/oapi-codegen/nethttp-middleware"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen/spec"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

type (
	Pinger       interface{ Ping(context.Context) error }
	Dependencies struct{ Postgres, Valkey, Sync Pinger }
	Server       struct {
		unimplemented
		dependencies Dependencies
		config       config.Config
	}
)

func New(cfg config.Config, deps Dependencies, logger *slog.Logger) (http.Handler, error) {
	document, err := openapi3.NewLoader().LoadFromData(spec.Public)
	if err != nil {
		return nil, err
	}
	server := &Server{dependencies: deps, config: cfg}
	requestError := func(w http.ResponseWriter, r *http.Request, err error) {
		writeError(logger, w, r, validationError(err))
	}
	responseError := func(w http.ResponseWriter, r *http.Request, err error) { writeError(logger, w, r, err) }
	strict := apigen.NewStrictHandlerWithOptions(server, []apigen.StrictMiddlewareFunc{recordOperation}, apigen.StrictHTTPServerOptions{RequestErrorHandlerFunc: requestError, ResponseErrorHandlerFunc: responseError})
	routes := apigen.HandlerWithOptions(strict, apigen.StdHTTPServerOptions{ErrorHandlerFunc: requestError})
	validator := middleware.OapiRequestValidatorWithOptions(document, &middleware.Options{DoNotValidateServers: true, Options: openapi3filter.Options{AuthenticationFunc: func(context.Context, *openapi3filter.AuthenticationInput) error { return nil }, MultiError: true}, ErrorHandlerWithOpts: func(_ context.Context, err error, w http.ResponseWriter, r *http.Request, opts middleware.ErrorHandlerOpts) {
		if opts.StatusCode == http.StatusNotFound {
			writeError(logger, w, r, apperr.NotFound())
			return
		}
		requestError(w, r, err)
	}})
	handler := validator(routes)
	handler = bodyLimit(logger, handler)
	handler = security(cfg, logger, handler)
	handler = otelhttp.NewHandler(handler, "mirro-api")
	handler = accessLog(logger, handler)
	handler = recoverPanic(logger, handler)
	handler = identify(handler)
	return handler, nil
}

func (s *Server) GetConfig(_ context.Context, _ apigen.GetConfigRequestObject) (apigen.GetConfigResponseObject, error) {
	return apigen.GetConfig200JSONResponse{ApiUrl: s.config.APIPublicURL, GithubEnabled: s.config.GithubClientID != "", SyncUrl: s.config.SyncPublicURL}, nil
}

func Internal(logger *slog.Logger) http.Handler {
	return identify(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { writeError(logger, w, r, apperr.NotFound()) }))
}
