package auth

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
)

// defaultPreferences say that nothing is saved, so the device keeps its own look and saves it.
var defaultPreferences = apigen.Preferences{
	Theme:    apigen.PreferencesThemeSystem,
	Contrast: apigen.PreferencesContrastSystem,
	Saved:    false,
}

func (h *Handler) GetMyPreferences(ctx context.Context, _ apigen.GetMyPreferencesRequestObject) (apigen.GetMyPreferencesResponseObject, error) {
	identity, err := RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	preferences, err := h.service.GetPreferences(ctx, identity.UserID)
	if err != nil {
		return nil, err
	}
	return apigen.GetMyPreferences200JSONResponse(preferences), nil
}

func (h *Handler) PutMyPreferences(ctx context.Context, request apigen.PutMyPreferencesRequestObject) (apigen.PutMyPreferencesResponseObject, error) {
	identity, err := RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	if request.Body == nil {
		return nil, apperr.ValidationError()
	}
	preferences, err := h.service.PutPreferences(ctx, identity.UserID, *request.Body)
	if err != nil {
		return nil, err
	}
	return apigen.PutMyPreferences200JSONResponse(preferences), nil
}

func (s *Service) GetPreferences(ctx context.Context, userID uuid.UUID) (apigen.Preferences, error) {
	row, err := db.New(s.store.pool).GetUserPreferences(ctx, pgUUID(userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return defaultPreferences, nil
	}
	if err != nil {
		return apigen.Preferences{}, err
	}
	return preferencesResponse(row), nil
}

func (s *Service) PutPreferences(ctx context.Context, userID uuid.UUID, input apigen.PreferencesInput) (apigen.Preferences, error) {
	if !input.Theme.Valid() {
		return apigen.Preferences{}, profileValidation("theme", "invalid_enum")
	}
	if !input.Contrast.Valid() {
		return apigen.Preferences{}, profileValidation("contrast", "invalid_enum")
	}
	row, err := db.New(s.store.pool).UpsertUserPreferences(ctx, db.UpsertUserPreferencesParams{
		UserID:   pgUUID(userID),
		Theme:    string(input.Theme),
		Contrast: string(input.Contrast),
	})
	if err != nil {
		return apigen.Preferences{}, err
	}
	return preferencesResponse(row), nil
}

func preferencesResponse(row db.UserPreference) apigen.Preferences {
	return apigen.Preferences{
		Theme:    apigen.PreferencesTheme(row.Theme),
		Contrast: apigen.PreferencesContrast(row.Contrast),
		Saved:    true,
	}
}
