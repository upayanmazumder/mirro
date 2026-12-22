package httpapi

import (
	"context"
	"crypto/subtle"
	"log/slog"
	"net/http"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	middleware "github.com/oapi-codegen/nethttp-middleware"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/internalapigen"
	"github.com/upayanmazumder/mirro/services/api/internal/internalapigen/spec"
)

type AIWorker interface {
	StartAiJob(context.Context, internalapigen.StartAiJobRequestObject) (internalapigen.StartAiJobResponseObject, error)
	ProgressAiJob(context.Context, internalapigen.ProgressAiJobRequestObject) (internalapigen.ProgressAiJobResponseObject, error)
	CompleteAiJob(context.Context, internalapigen.CompleteAiJobRequestObject) (internalapigen.CompleteAiJobResponseObject, error)
	FailAiJob(context.Context, internalapigen.FailAiJobRequestObject) (internalapigen.FailAiJobResponseObject, error)
	GetAiJobAudio(context.Context, internalapigen.GetAiJobAudioRequestObject) (internalapigen.GetAiJobAudioResponseObject, error)
	GetAiAuthor(context.Context, internalapigen.GetAiAuthorRequestObject) (internalapigen.GetAiAuthorResponseObject, error)
}
type InternalThreads interface {
	CreateInternalThread(context.Context, internalapigen.CreateInternalThreadRequestObject) (internalapigen.CreateInternalThreadResponseObject, error)
	DeleteInternalThread(context.Context, internalapigen.DeleteInternalThreadRequestObject) (internalapigen.DeleteInternalThreadResponseObject, error)
}
type (
	InternalDependencies struct {
		AIWorker AIWorker
		Threads  InternalThreads
	}
	internalServer struct {
		AIWorker
		InternalThreads
	}
)

func Internal(logger *slog.Logger, token string, deps InternalDependencies) (http.Handler, error) {
	document, err := openapi3.NewLoader().LoadFromData(spec.Internal)
	if err != nil {
		return nil, err
	}
	requestError := func(w http.ResponseWriter, r *http.Request, err error) {
		writeError(logger, w, r, validationError(err))
	}
	responseError := func(w http.ResponseWriter, r *http.Request, err error) { writeError(logger, w, r, err) }
	strict := internalapigen.NewStrictHandlerWithOptions(&internalServer{deps.AIWorker, deps.Threads}, nil, internalapigen.StrictHTTPServerOptions{RequestErrorHandlerFunc: requestError, ResponseErrorHandlerFunc: responseError})
	generated := internalapigen.HandlerWithOptions(strict, internalapigen.StdHTTPServerOptions{ErrorHandlerFunc: requestError})
	routes := http.NewServeMux()
	if deps.AIWorker != nil {
		routes.Handle("/internal/ai-jobs/", generated)
		routes.Handle("GET /internal/ai-author", generated)
	}
	if deps.Threads != nil {
		routes.Handle("POST /internal/boards/{board_id}/threads", generated)
		routes.Handle("DELETE /internal/threads/{thread_id}", generated)
	}
	routes.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { writeError(logger, w, r, apperr.NotFound()) })
	validator := middleware.OapiRequestValidatorWithOptions(document, &middleware.Options{DoNotValidateServers: true, Options: openapi3filter.Options{AuthenticationFunc: func(context.Context, *openapi3filter.AuthenticationInput) error { return nil }, MultiError: true}, ErrorHandlerWithOpts: func(_ context.Context, err error, w http.ResponseWriter, r *http.Request, opts middleware.ErrorHandlerOpts) {
		if opts.StatusCode == http.StatusNotFound {
			writeError(logger, w, r, apperr.NotFound())
			return
		}
		requestError(w, r, err)
	}})
	validated := validator(routes)
	authenticated := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if token == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Mirro-Internal-Token")), []byte(token)) != 1 {
			writeError(logger, w, r, apperr.Unauthenticated())
			return
		}
		validated.ServeHTTP(w, r)
	})
	return identify(recoverPanic(logger, bodyLimit(logger, authenticated))), nil
}
