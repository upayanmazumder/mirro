package auth

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

const sessionRevokedChannel = "mirro:sessions"

func (s *Service) Refresh(ctx context.Context, rawToken string) (SessionResult, error) {
	if !strings.HasPrefix(rawToken, refreshTokenPrefix) {
		return SessionResult{}, apperr.SessionExpired()
	}
	hash := hashToken(rawToken)
	var result SessionResult
	var revoked bool
	err := postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		token, err := q.GetRefreshTokenForUpdate(ctx, hash)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.SessionExpired()
		}
		if err != nil {
			return err
		}
		now := s.now()
		if !token.ExpiresAt.Valid || !now.Before(token.ExpiresAt.Time) {
			return apperr.SessionExpired()
		}
		session, err := q.GetSessionForUpdate(ctx, token.SessionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.SessionExpired()
		}
		if err != nil {
			return err
		}
		if !session.ExpiresAt.Valid || !now.Before(session.ExpiresAt.Time) || session.RevokedAt.Valid {
			return apperr.SessionExpired()
		}
		user, err := q.GetUserByID(ctx, session.UserID)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.SessionExpired()
		}
		if err != nil {
			return err
		}
		if !token.RotatedAt.Valid {
			childRaw, err := s.newRefreshToken()
			if err != nil {
				return err
			}
			expires := refreshExpiry(now, session.ExpiresAt.Time, s.cfg.RefreshTokenTTL)
			child, err := q.CreateRefreshToken(ctx, db.CreateRefreshTokenParams{
				SessionID: session.ID,
				TokenHash: hashToken(childRaw),
				ParentID:  token.ID,
				ExpiresAt: pgTime(expires),
			})
			if err != nil {
				return err
			}
			if err = q.RotateRefreshToken(ctx, db.RotateRefreshTokenParams{ID: token.ID, ReplacedBy: child.ID}); err != nil {
				return err
			}
			if err = q.TouchSession(ctx, session.ID); err != nil {
				return err
			}
			access, expiry, err := s.tokens.Sign(uuidFrom(user.ID), uuidFrom(session.ID))
			if err != nil {
				return err
			}
			result = SessionResult{
				Session:      apigen.Session{AccessToken: access, ExpiresAt: expiry, User: userResponse(user)},
				RefreshToken: childRaw,
			}
			return nil
		}
		if token.ReplacedBy.Valid && now.Sub(token.RotatedAt.Time) < reuseGrace {
			child, err := q.GetRefreshTokenByID(ctx, token.ReplacedBy)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if err == nil && child.SessionID == session.ID {
				access, expiry, err := s.tokens.Sign(uuidFrom(user.ID), uuidFrom(session.ID))
				if err != nil {
					return err
				}
				result = SessionResult{Session: apigen.Session{AccessToken: access, ExpiresAt: expiry, User: userResponse(user)}}
				return nil
			}
		}
		if _, err = q.RevokeSession(ctx, session.ID); err != nil {
			return err
		}
		if err = events.Publish(ctx, tx, sessionRevokedChannel, apigen.SessionRevokedEvent{
			Sid:  uuidFrom(session.ID),
			Type: apigen.SessionRevokedEventTypeSessionRevoked,
		}); err != nil {
			return err
		}
		revoked = true
		return nil
	})
	if err != nil {
		return SessionResult{}, err
	}
	if revoked {
		return SessionResult{}, apperr.SessionRevoked()
	}
	return result, nil
}

func (s *Service) Logout(ctx context.Context, rawToken string) error {
	if !strings.HasPrefix(rawToken, refreshTokenPrefix) {
		return apperr.Unauthenticated()
	}
	hash := hashToken(rawToken)
	return postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		token, err := q.GetRefreshTokenForUpdate(ctx, hash)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.Unauthenticated()
		}
		if err != nil {
			return err
		}
		session, err := q.GetSessionForUpdate(ctx, token.SessionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.Unauthenticated()
		}
		if err != nil {
			return err
		}
		revoked, err := q.RevokeSession(ctx, session.ID)
		if err != nil {
			return err
		}
		if revoked == 0 {
			return nil
		}
		return events.Publish(ctx, tx, sessionRevokedChannel, apigen.SessionRevokedEvent{
			Sid:  uuidFrom(session.ID),
			Type: apigen.SessionRevokedEventTypeSessionRevoked,
		})
	})
}

func (s *Service) GetMe(ctx context.Context, userID uuid.UUID) (apigen.User, error) {
	user, err := db.New(s.store.pool).GetUserByID(ctx, pgUUID(userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.User{}, apperr.Unauthenticated()
	}
	if err != nil {
		return apigen.User{}, err
	}
	return userResponse(user), nil
}
