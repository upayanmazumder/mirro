package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/idempotency"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

// reservedEmailDomain and its subdomains belong to system and eval accounts. Signup must not
// claim them, or a system account would attach to a user-held password and eval cleanup
// would treat a real account as an eval account.
const reservedEmailDomain = "mirro.local"

func isReservedEmail(email string) bool {
	_, domain, _ := strings.Cut(strings.ToLower(email), "@")
	return domain == reservedEmailDomain || strings.HasSuffix(domain, "."+reservedEmailDomain)
}

func (s *Service) Signup(ctx context.Context, input apigen.SignupInput, meta RequestMeta) (SessionResult, error) {
	if isReservedEmail(string(input.Email)) {
		return SessionResult{}, apperr.ValidationError()
	}
	if err := s.checkSignupLimit(ctx, meta.IP); err != nil {
		return SessionResult{}, err
	}
	passwordHash, err := s.hashing.hash(ctx, input.Password)
	if err != nil {
		return SessionResult{}, err
	}
	var result SessionResult
	err = postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		email := string(input.Email)
		nested, err := tx.Begin(ctx)
		if err != nil {
			return err
		}
		user, err := db.New(nested).CreateUser(ctx, db.CreateUserParams{Email: email, Name: input.Name, PasswordHash: pgtype.Text{String: passwordHash, Valid: true}})
		if err != nil {
			_ = nested.Rollback(ctx)
			if isUniqueViolation(err, "users_email_key") {
				return s.replaySignup(ctx, tx, q, email, meta, &result)
			}
			return err
		}
		if err = nested.Commit(ctx); err != nil {
			return err
		}
		session, refresh, err := s.createSession(ctx, q, user, meta)
		if err != nil {
			return err
		}
		result = SessionResult{Session: session, RefreshToken: refresh, Created: true}
		if meta.IdempotencyKey == "" {
			return nil
		}
		body, err := json.Marshal(session) //nolint:gosec // Stored for exact signup replay; the session schema owns the token field.
		if err != nil {
			return err
		}
		return idempotency.Record(ctx, tx, uuidFrom(user.ID), meta.IdempotencyKey, http.MethodPost, signupPath, meta.RequestHash, http.StatusCreated, body)
	})
	if err != nil {
		return SessionResult{}, err
	}
	if result.Created {
		s.rememberAddress(ctx, string(input.Email), meta.IP)
	}
	return result, nil
}

func (s *Service) replaySignup(ctx context.Context, tx pgx.Tx, q *db.Queries, email string, meta RequestMeta, result *SessionResult) error {
	user, err := q.GetUserByEmail(ctx, email)
	if err != nil {
		return err
	}
	// An OAuth link removes the password from an account that signup created. A replay
	// after the link would hand the signup caller a refresh token for the new owner's session.
	if !user.PasswordHash.Valid || meta.IdempotencyKey == "" {
		return apperr.EmailTaken()
	}
	entry, err := idempotency.Get(ctx, tx, uuidFrom(user.ID), meta.IdempotencyKey)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.EmailTaken()
	}
	if err != nil {
		return err
	}
	var body []byte
	var status int16
	if status, body, err = idempotency.Resolve(entry, meta.RequestHash); err != nil {
		return err
	}
	if status != http.StatusCreated {
		return apperr.InternalError()
	}
	var session apigen.Session
	if err = json.Unmarshal(body, &session); err != nil {
		return err
	}
	refresh, err := s.reissueRefresh(ctx, q, user.ID)
	if err != nil {
		return err
	}
	*result = SessionResult{Session: session, RefreshToken: refresh, Replayed: true}
	return nil
}

func (s *Service) reissueRefresh(ctx context.Context, q *db.Queries, userID pgtype.UUID) (string, error) {
	session, err := q.GetLatestActiveSession(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	raw, err := s.newRefreshToken()
	if err != nil {
		return "", err
	}
	expires := refreshExpiry(s.now(), session.ExpiresAt.Time, s.cfg.RefreshTokenTTL)
	if _, err = q.CreateRefreshToken(ctx, db.CreateRefreshTokenParams{SessionID: session.ID, TokenHash: hashToken(raw), ExpiresAt: pgTime(expires)}); err != nil {
		return "", err
	}
	return raw, nil
}
