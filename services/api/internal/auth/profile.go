package auth

import (
	"context"
	"encoding/json"
	"errors"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
)

func (h *Handler) UpdateMe(ctx context.Context, request apigen.UpdateMeRequestObject) (apigen.UpdateMeResponseObject, error) {
	identity, err := RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	user, err := h.service.UpdateMe(ctx, identity.UserID, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.UpdateMe200JSONResponse(user), nil
}

func (s *Service) UpdateMe(ctx context.Context, userID uuid.UUID, input apigen.ProfilePatch) (apigen.User, error) {
	params := db.UpdateProfileParams{ID: pgUUID(userID), SetAvatar: len(input.AvatarUrl) > 0}
	if input.Name != nil {
		n := utf8.RuneCountInString(*input.Name)
		if n < 1 {
			return apigen.User{}, profileValidation("name", "too_short")
		}
		if n > 80 {
			return apigen.User{}, profileValidation("name", "too_long")
		}
		params.Name = pgtype.Text{String: *input.Name, Valid: true}
	}
	if params.SetAvatar {
		var avatar *string
		if err := json.Unmarshal(input.AvatarUrl, &avatar); err != nil {
			return apigen.User{}, profileValidation("avatar_url", "invalid_format")
		}
		if avatar != nil {
			if utf8.RuneCountInString(*avatar) > 500 {
				return apigen.User{}, profileValidation("avatar_url", "too_long")
			}
			params.AvatarUrl = pgtype.Text{String: *avatar, Valid: true}
			if httpsAvatar(params.AvatarUrl) == nil {
				return apigen.User{}, profileValidation("avatar_url", "https_required")
			}
		}
	}
	user, err := db.New(s.store.pool).UpdateProfile(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.User{}, apperr.Unauthenticated()
	}
	if err != nil {
		return apigen.User{}, err
	}
	return userResponse(user), nil
}

func profileValidation(field, code string) *apperr.Error {
	err := apperr.ValidationError()
	err.Fields = []apperr.FieldError{{Field: field, Code: code}}
	return err
}
