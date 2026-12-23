package idempotency

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

type Middleware struct {
	store    Queryer
	logger   *slog.Logger
	userID   func(context.Context) (uuid.UUID, bool)
	writeErr func(http.ResponseWriter, *http.Request, error)
}

func NewMiddleware(store Queryer, logger *slog.Logger, userID func(context.Context) (uuid.UUID, bool), writeErr func(http.ResponseWriter, *http.Request, error)) *Middleware {
	return &Middleware{store: store, logger: logger, userID: userID, writeErr: writeErr}
}

func (m *Middleware) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := r.Header.Get(Header)
		if key == "" || r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}
		user, ok := m.userID(r.Context())
		if !ok {
			next.ServeHTTP(w, r)
			return
		}
		if _, err := uuid.Parse(key); err != nil {
			m.writeErr(w, r, fieldError("Idempotency-Key", "invalid_format"))
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			if _, ok = errors.AsType[*http.MaxBytesError](err); ok {
				m.writeErr(w, r, apperr.RequestTooLarge())
				return
			}
			m.writeErr(w, r, err)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		hash := Hash(r.Method, r.URL.Path, body)
		claimed, entry, err := Claim(r.Context(), m.store, user, key, r.Method, r.URL.Path, hash)
		if err != nil {
			m.writeErr(w, r, err)
			return
		}
		if !claimed {
			status, response, resolveErr := Resolve(*entry, hash)
			if resolveErr != nil {
				if domain, isDomain := errors.AsType[*apperr.Error](resolveErr); isDomain && domain.Code == "idempotency_in_progress" {
					w.Header().Set("Retry-After", "1")
				}
				m.writeErr(w, r, resolveErr)
				return
			}
			writeStored(w, status, response)
			return
		}
		recorder := &capture{ResponseWriter: w}
		m.serve(recorder, r, next, user, key)
		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		// A client that hangs up cancels the request context. The claim still has to finish,
		// or every retry with this key gets idempotency_in_progress for 24 hours.
		if err = Complete(context.WithoutCancel(r.Context()), m.store, user, key, int16(status), recorder.body.Bytes()); err != nil {
			m.logger.ErrorContext(r.Context(), "store idempotent response", slog.Any("error", err))
		}
		if status != http.StatusNoContent {
			w.WriteHeader(status)
			if recorder.body.Len() > 0 {
				if _, err = w.Write(recorder.body.Bytes()); err != nil {
					m.logger.ErrorContext(r.Context(), "write captured response", slog.Any("error", err))
				}
			}
		} else {
			w.WriteHeader(status)
		}
	})
}

// serve runs the handler. A panic leaves the claim without a response, so it releases the
// claim and lets the client retry with the same key.
func (m *Middleware) serve(w http.ResponseWriter, r *http.Request, next http.Handler, user uuid.UUID, key string) {
	defer func() {
		if recovered := recover(); recovered != nil {
			if err := Release(context.WithoutCancel(r.Context()), m.store, user, key); err != nil {
				m.logger.ErrorContext(r.Context(), "release idempotency claim", slog.Any("error", err))
			}
			panic(recovered)
		}
	}()
	next.ServeHTTP(w, r)
}

func fieldError(field, code string) *apperr.Error {
	domain := apperr.ValidationError()
	domain.Fields = []apperr.FieldError{{Field: field, Code: code}}
	return domain
}

func writeStored(w http.ResponseWriter, status int16, response []byte) {
	w.Header().Set("Idempotent-Replayed", "true")
	if status == http.StatusNoContent {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if len(response) > 0 && string(response) != "null" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(int(status))
		_, _ = w.Write(response) //nolint:gosec // The stored body is the JSON response of the same handler.
		return
	}
	w.WriteHeader(int(status))
}

type capture struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (c *capture) WriteHeader(status int) {
	if c.status == 0 {
		c.status = status
	}
}

func (c *capture) Write(p []byte) (int, error) {
	if c.status == 0 {
		c.status = http.StatusOK
	}
	return c.body.Write(p)
}
