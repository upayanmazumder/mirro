package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func TestErrorCatalogCoverage(t *testing.T) {
	constructors := []func() *apperr.Error{apperr.InternalError, apperr.ValidationError, apperr.Unauthenticated, apperr.TokenExpired, apperr.InvalidCredentials, apperr.SessionExpired, apperr.SessionRevoked, apperr.CsrfOriginMismatch, apperr.Forbidden, apperr.EmailTaken, apperr.OauthStateMismatch, apperr.OauthProviderUnavailable, apperr.OauthEmailUnverified, apperr.WorkspaceNotFound, apperr.BoardNotFound, apperr.BoardNotDeleted, apperr.UserNotFound, apperr.MemberNotFound, apperr.MemberExists, apperr.LastOwner, apperr.LinkNotFound, apperr.LinkExpired, apperr.ObjectNotFound, apperr.BoardFull, apperr.VersionNotFound, apperr.VersionRestoreConflict, apperr.ThreadNotFound, apperr.CommentNotFound, apperr.AiJobNotFound, apperr.AiJobStateConflict, apperr.NotRevertible, apperr.AiProviderUnavailable, apperr.AiOutputInvalid, apperr.AiJobTimeout, apperr.AiJobRetriesExhausted, apperr.AudioTooLarge, apperr.UnsupportedAudioType, apperr.AudioTooLong, apperr.RateLimited, apperr.InvalidCursor, apperr.IdempotencyKeyMismatch, apperr.IdempotencyInProgress, apperr.ReadOnly, apperr.FrameTooLarge, apperr.NotFound, apperr.ServiceUnavailable, apperr.RequestTooLarge, apperr.NetworkError, apperr.RequestTimeout, apperr.InvalidResponse}
	seen := map[string]bool{}
	logger := slog.New(slog.DiscardHandler)
	for _, constructor := range constructors {
		domain := constructor()
		seen[domain.Code] = true
		t.Run(domain.Code, func(t *testing.T) {
			domain.Cause = errors.New("private cause")
			response := httptest.NewRecorder()
			identify(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { writeError(logger, w, r, domain) })).ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
			var body map[string]map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if response.Code != apperr.Statuses[domain.Code] || body["error"]["code"] != domain.Code || body["error"]["message"] != domain.Error() || body["error"]["request_id"] == "" {
				t.Fatalf("status=%d body=%v", response.Code, body)
			}
			if !errors.Is(domain, domain.Cause) {
				t.Fatal("cause lost")
			}
		})
	}
	for code := range apperr.Statuses {
		if !seen[code] {
			t.Errorf("missing constructor mapping for %s", code)
		}
	}
}
