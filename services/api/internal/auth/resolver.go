package auth

import (
	"context"
	"crypto/sha256"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
)

const (
	bearerPrefix   = "Bearer "
	apiTokenPrefix = "mro_"
)

func (s *Service) Resolve(ctx context.Context, authorization string) (Identity, error) {
	if !strings.HasPrefix(authorization, bearerPrefix) {
		return Identity{}, apperr.Unauthenticated()
	}
	raw := strings.TrimSpace(strings.TrimPrefix(authorization, bearerPrefix))
	if raw == "" {
		return Identity{}, apperr.Unauthenticated()
	}
	if strings.Count(raw, ".") == 2 {
		return s.resolveAccessToken(ctx, raw)
	}
	if strings.HasPrefix(raw, apiTokenPrefix) {
		return s.resolveAPIToken(ctx, raw)
	}
	return Identity{}, apperr.Unauthenticated()
}

func (s *Service) resolveAccessToken(ctx context.Context, raw string) (Identity, error) {
	identity, err := s.tokens.Verify(raw)
	if err != nil {
		return Identity{}, err
	}
	q := db.New(s.store.pool)
	session, err := q.GetSession(ctx, pgUUID(identity.SessionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Identity{}, apperr.Unauthenticated()
	}
	if err != nil {
		return Identity{}, err
	}
	if uuidFrom(session.UserID) != identity.UserID {
		return Identity{}, apperr.Unauthenticated()
	}
	if session.RevokedAt.Valid {
		return Identity{}, apperr.SessionRevoked()
	}
	if !session.ExpiresAt.Valid || !s.now().Before(session.ExpiresAt.Time) {
		return Identity{}, apperr.SessionExpired()
	}
	if err = q.TouchSession(ctx, session.ID); err != nil {
		return Identity{}, err
	}
	return identity, nil
}

func (s *Service) resolveAPIToken(ctx context.Context, raw string) (Identity, error) {
	sum := sha256.Sum256([]byte(raw))
	q := db.New(s.store.pool)
	token, err := q.GetAPITokenByHash(ctx, sum[:])
	if errors.Is(err, pgx.ErrNoRows) {
		return Identity{}, apperr.Unauthenticated()
	}
	if err != nil {
		return Identity{}, err
	}
	if token.RevokedAt.Valid || !token.ExpiresAt.Valid || !s.now().Before(token.ExpiresAt.Time) {
		return Identity{}, apperr.Unauthenticated()
	}
	if err = q.TouchAPIToken(ctx, token.ID); err != nil {
		return Identity{}, err
	}
	return Identity{UserID: uuidFrom(token.UserID), APITokenID: uuidFrom(token.ID)}, nil
}
