package authz

import (
	"context"
	"errors"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz/db"
)

type Authorizer struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Authorizer { return &Authorizer{pool: pool} }

func (a *Authorizer) Authorize(ctx context.Context, userID, boardID uuid.UUID, capability Capability) (Role, error) {
	raw, err := db.New(a.pool).GetBoardRole(ctx, db.GetBoardRoleParams{UserID: pgUUID(userID), BoardID: pgUUID(boardID)})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.BoardNotFound()
	}
	if err != nil {
		return "", err
	}
	role := Role(raw)
	if !Allows(role, capability) {
		return "", apperr.Forbidden()
	}
	return role, nil
}

func (a *Authorizer) AuthorizeWorkspace(ctx context.Context, userID, workspaceID uuid.UUID, capability Capability) (Role, error) {
	raw, err := db.New(a.pool).GetWorkspaceRole(ctx, db.GetWorkspaceRoleParams{UserID: pgUUID(userID), WorkspaceID: pgUUID(workspaceID)})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.WorkspaceNotFound()
	}
	if err != nil {
		return "", err
	}
	role := Role(raw)
	if !Allows(role, capability) {
		return "", apperr.Forbidden()
	}
	return role, nil
}

func Allows(role Role, capability Capability) bool {
	return slices.Contains(Capabilities(role), capability)
}

func ValidRole(role Role) bool {
	switch role {
	case RoleOwner, RoleEditor, RoleCommenter, RoleViewer:
		return true
	default:
		return false
	}
}

func APICapabilities(role Role) []apigen.Capability {
	capabilities := Capabilities(role)
	result := make([]apigen.Capability, len(capabilities))
	for i, capability := range capabilities {
		result[i] = apigen.Capability(capability)
	}
	return result
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }
