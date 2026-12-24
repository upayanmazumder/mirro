package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"golang.org/x/oauth2"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

const googleStateCookiePath = "/api/auth/google"

func (s *Service) GoogleStart() (string, string, error) {
	if !s.google.enabled() {
		return "", "", apperr.NotFound()
	}
	state, err := randomURLToken()
	if err != nil {
		return "", "", err
	}
	verifier := oauth2.GenerateVerifier()
	return s.google.authorizeURL(s.googleRedirectURI(), state, verifier), state + "." + verifier, nil
}

func (s *Service) GoogleCallback(ctx context.Context, code, state, cookieValue string, meta RequestMeta) (SessionResult, error) {
	if !s.google.enabled() {
		return SessionResult{}, apperr.NotFound()
	}
	cookieState, verifier, ok := parseOAuthStateCookie(cookieValue)
	if !ok || state == "" || subtle.ConstantTimeCompare([]byte(state), []byte(cookieState)) != 1 {
		return SessionResult{}, apperr.OauthStateMismatch()
	}
	identity, err := s.google.fetchIdentity(ctx, s.googleRedirectURI(), code, verifier)
	if err != nil {
		return SessionResult{}, err
	}
	var result SessionResult
	err = postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, created, err := upsertGoogleUser(ctx, tx, q, identity)
		if err != nil {
			return err
		}
		session, refresh, err := s.createSession(ctx, q, user, meta)
		if err != nil {
			return err
		}
		result = SessionResult{Session: session, RefreshToken: refresh, Created: created}
		return nil
	})
	if err != nil {
		return SessionResult{}, err
	}
	return result, nil
}

// upsertGoogleUser finds a returning user by the Google subject first. Google lets people
// change the email on an account, so the email only matches on the first sign-in.
func upsertGoogleUser(ctx context.Context, tx pgx.Tx, q *db.Queries, identity googleIdentity) (db.User, bool, error) {
	sub := pgtype.Text{String: identity.Subject, Valid: true}
	avatar := nullableText(identity.AvatarURL)
	name := googleDisplayName(identity)
	user, err := q.GetUserByGoogleSub(ctx, sub)
	if err == nil {
		updated, err := q.UpdateGoogleProfile(ctx, db.UpdateGoogleProfileParams{ID: user.ID, Name: name, AvatarUrl: avatar})
		return updated, false, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return db.User{}, false, err
	}
	user, err = q.GetUserByEmail(ctx, identity.Email)
	if err == nil {
		linked, err := linkGoogleUser(ctx, tx, q, user, sub, avatar)
		return linked, false, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return db.User{}, false, err
	}
	return createGoogleUser(ctx, tx, q, identity, name, sub, avatar)
}

func createGoogleUser(ctx context.Context, tx pgx.Tx, q *db.Queries, identity googleIdentity, name string, sub, avatar pgtype.Text) (db.User, bool, error) {
	nested, err := tx.Begin(ctx)
	if err != nil {
		return db.User{}, false, err
	}
	created, err := db.New(nested).CreateGoogleUser(ctx, db.CreateGoogleUserParams{
		Email:     identity.Email,
		Name:      name,
		AvatarUrl: avatar,
		GoogleSub: sub,
	})
	if err == nil {
		if err = nested.Commit(ctx); err != nil {
			return db.User{}, false, err
		}
		return created, true, nil
	}
	_ = nested.Rollback(ctx)
	if isUniqueViolation(err, "users_google_sub_key") {
		existing, err := q.GetUserByGoogleSub(ctx, sub)
		return existing, false, err
	}
	if isUniqueViolation(err, "users_email_key") {
		user, findErr := q.GetUserByEmail(ctx, identity.Email)
		if findErr != nil {
			return db.User{}, false, findErr
		}
		linked, err := linkGoogleUser(ctx, tx, q, user, sub, avatar)
		return linked, false, err
	}
	return db.User{}, false, err
}

// linkGoogleUser attaches a Google identity to an account found by email.
// Google verified the email, but password signup did not. The link removes the password
// and ends every existing session, so only the verified owner keeps access.
// The link keeps github_id, so either provider signs in to the same account.
func linkGoogleUser(ctx context.Context, tx pgx.Tx, q *db.Queries, user db.User, sub, avatar pgtype.Text) (db.User, error) {
	nested, err := tx.Begin(ctx)
	if err != nil {
		return db.User{}, err
	}
	linked, err := db.New(nested).LinkGoogleUser(ctx, db.LinkGoogleUserParams{ID: user.ID, GoogleSub: sub, AvatarUrl: avatar})
	if err != nil {
		_ = nested.Rollback(ctx)
		// A parallel callback for the same Google account linked it first.
		if isUniqueViolation(err, "users_google_sub_key") {
			return q.GetUserByGoogleSub(ctx, sub)
		}
		return db.User{}, err
	}
	if err = nested.Commit(ctx); err != nil {
		return db.User{}, err
	}
	return linked, revokeLinkedSessions(ctx, tx, q, user.ID)
}

func (s *Service) googleRedirectURI() string {
	return strings.TrimRight(s.cfg.APIPublicURL, "/") + "/api/auth/google/callback"
}

func googleDisplayName(identity googleIdentity) string {
	if name := strings.TrimSpace(identity.Name); name != "" {
		return name
	}
	local, _, _ := strings.Cut(identity.Email, "@")
	return local
}
