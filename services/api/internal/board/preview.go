package board

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board/db"
)

const maxPreviewBytes = 262144

func (h *Handler) PutBoardPreview(ctx context.Context, request apigen.PutBoardPreviewRequestObject) (apigen.PutBoardPreviewResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardEdit); err != nil {
		return nil, err
	}
	r, ok := auth.RequestFrom(ctx)
	if !ok {
		return nil, apperr.ValidationError()
	}
	contentType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || (contentType != "image/webp" && contentType != "image/png") {
		return nil, validationError("body", "invalid_format")
	}
	body := request.WebPBody
	if contentType == "image/png" {
		body = request.PNGBody
	}
	if err = h.service.PutPreview(ctx, request.BoardId, contentType, body); err != nil {
		return nil, err
	}
	return apigen.PutBoardPreview204Response{}, nil
}

func (s *Service) PutPreview(ctx context.Context, boardID uuid.UUID, contentType string, body io.Reader) error {
	if body == nil {
		return validationError("body", "required")
	}
	data, err := io.ReadAll(io.LimitReader(body, maxPreviewBytes+1))
	if err != nil {
		return err
	}
	if len(data) > maxPreviewBytes {
		return apperr.RequestTooLarge()
	}
	if len(data) == 0 {
		return validationError("body", "too_short")
	}
	return db.New(s.pool).UpsertBoardPreview(ctx, db.UpsertBoardPreviewParams{BoardID: pgUUID(boardID), ContentType: contentType, Data: data})
}

func (h *Handler) GetBoardPreview(ctx context.Context, request apigen.GetBoardPreviewRequestObject) (apigen.GetBoardPreviewResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	preview, err := h.service.GetPreview(ctx, request.BoardId)
	if err != nil {
		return nil, err
	}
	return previewResponse{preview: preview, notModified: matchesPreviewETag(request.Params.IfNoneMatch, preview.UpdatedAt.Time)}, nil
}

func (s *Service) GetPreview(ctx context.Context, boardID uuid.UUID) (db.BoardPreview, error) {
	preview, err := db.New(s.pool).GetBoardPreview(ctx, pgUUID(boardID))
	if errors.Is(err, pgx.ErrNoRows) {
		return db.BoardPreview{}, apperr.NotFound()
	}
	return preview, err
}

type previewResponse struct {
	preview     db.BoardPreview
	notModified bool
}

func (response previewResponse) VisitGetBoardPreviewResponse(w http.ResponseWriter) error {
	w.Header().Set("Cache-Control", "private, max-age=60")
	w.Header().Set("ETag", previewETag(response.preview.UpdatedAt.Time))
	if response.notModified {
		w.WriteHeader(http.StatusNotModified)
		return nil
	}
	w.Header().Set("Content-Type", response.preview.ContentType)
	w.Header().Set("Content-Length", fmt.Sprint(len(response.preview.Data)))
	w.WriteHeader(http.StatusOK)
	_, err := io.Copy(w, bytes.NewReader(response.preview.Data))
	return err
}

func previewETag(updatedAt time.Time) string { return fmt.Sprintf("\"%d\"", updatedAt.UnixMilli()) }

func matchesPreviewETag(header *string, updatedAt time.Time) bool {
	if header == nil {
		return false
	}
	etag := previewETag(updatedAt)
	for value := range strings.SplitSeq(*header, ",") {
		value = strings.TrimSpace(value)
		if value == "*" || strings.TrimPrefix(value, "W/") == etag {
			return true
		}
	}
	return false
}

func previewTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	return &value.Time
}
