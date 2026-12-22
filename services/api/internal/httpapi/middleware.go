package httpapi

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"slices"
	"strings"

	"github.com/felixge/httpsnoop"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
)

type (
	requestIDKey    struct{}
	requestMetadata struct{ id, operation string }
)

func requestID(ctx context.Context) string { return ctx.Value(requestIDKey{}).(*requestMetadata).id }

func recordOperation(next apigen.StrictHandlerFunc, operation string) apigen.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		ctx.Value(requestIDKey{}).(*requestMetadata).operation = operation
		return next(ctx, w, r, request)
	}
}

func identify(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := uuid.NewString()
		w.Header().Set("X-Request-ID", id)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), requestIDKey{}, &requestMetadata{id: id})))
	})
}

// clientAddress replaces RemoteAddr with the address in header when a proxy on a private
// network sent the request. Production sits behind Traefik, which Cloudflare reaches on
// public ranges only, and Cloudflare overwrites CF-Connecting-IP on every request.
// A public peer cannot set the header, so its own socket address stays in use.
func clientAddress(header string, next http.Handler) http.Handler {
	if header == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if ip := forwardedClient(r, header); ip != nil {
			r.RemoteAddr = net.JoinHostPort(ip.String(), "0")
		}
		next.ServeHTTP(w, r)
	})
}

func forwardedClient(r *http.Request, header string) net.IP {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	peer := net.ParseIP(host)
	if peer == nil || !peer.IsPrivate() && !peer.IsLoopback() && !peer.IsLinkLocalUnicast() {
		return nil
	}
	return net.ParseIP(strings.TrimSpace(r.Header.Get(header)))
}

func recoverPanic(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if p := recover(); p != nil {
				logger.ErrorContext(r.Context(), "request panicked", slog.Any("panic", p), slog.String("request_id", requestID(r.Context())))
				writeError(logger, w, r, apperr.InternalError())
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func observeHTTP(metrics *obs.Metrics, next http.Handler) http.Handler {
	if metrics == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capture := httpsnoop.CaptureMetrics(next, w, r)
		route := "unmatched"
		if metadata, ok := r.Context().Value(requestIDKey{}).(*requestMetadata); ok && metadata.operation != "" {
			route = metadata.operation
		}
		metrics.ObserveHTTP(route, capture.Code, capture.Duration)
	})
}

func accessLog(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metrics := httpsnoop.CaptureMetrics(next, w, r)
		operation := r.Context().Value(requestIDKey{}).(*requestMetadata).operation
		logger.InfoContext(r.Context(), "request", slog.String("method", r.Method), slog.String("operation", operation), slog.Int("status", metrics.Code), slog.Duration("duration", metrics.Duration), slog.String("request_id", requestID(r.Context())))
	})
}

func bodyLimit(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limit := int64(1 << 20)
		if r.Method == http.MethodPut && strings.HasSuffix(r.URL.Path, "/preview") {
			limit = 262144
		}
		if r.Method == http.MethodPost && r.Header.Get("Content-Type") != "" && strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
			limit = 5 << 19
		}
		if r.ContentLength > limit {
			writeError(logger, w, r, apperr.RequestTooLarge())
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit)
		next.ServeHTTP(w, r)
	})
}

func security(cfg config.Config, logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		w.Header().Set("Cache-Control", "no-store")
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Add("Vary", "Origin")
			allowed := slices.Contains(cfg.AllowedOrigins, origin) || (cfg.AllowedOriginPattern != nil && cfg.AllowedOriginPattern.MatchString(origin))
			if allowed {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Set("Access-Control-Allow-Credentials", "true")
				w.Header().Set("Access-Control-Expose-Headers", "ETag")
				if r.Method == http.MethodOptions {
					w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
					w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Idempotency-Key, If-None-Match")
					w.Header().Set("Access-Control-Max-Age", "600")
					w.WriteHeader(http.StatusNoContent)
					return
				}
			} else if r.Method == http.MethodOptions {
				writeError(logger, w, r, apperr.CsrfOriginMismatch())
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
