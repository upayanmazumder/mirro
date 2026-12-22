package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

const (
	oauthStateCookieName = "mirro_oauth_state"
	oauthStateCookiePath = "/api/auth/github"
	oauthStateTTL        = 10 * 60
	oauthStateBytes      = 32
)

func (s *Service) GithubStart() (string, string, error) {
	if !s.github.enabled() {
		return "", "", apperr.NotFound()
	}
	state, err := randomURLToken()
	if err != nil {
		return "", "", err
	}
	verifier, err := randomURLToken()
	if err != nil {
		return "", "", err
	}
	location, err := s.github.authorizeURL(s.githubRedirectURI(), state, pkceChallenge(verifier))
	if err != nil {
		return "", "", err
	}
	return location, state + "." + verifier, nil
}

func (s *Service) GithubCallback(ctx context.Context, code, state, cookieValue string, meta RequestMeta) (SessionResult, error) {
	if !s.github.enabled() {
		return SessionResult{}, apperr.NotFound()
	}
	cookieState, verifier, ok := parseOAuthStateCookie(cookieValue)
	if !ok || state == "" || subtle.ConstantTimeCompare([]byte(state), []byte(cookieState)) != 1 {
		return SessionResult{}, apperr.OauthStateMismatch()
	}
	identity, err := s.github.fetchIdentity(ctx, s.githubRedirectURI(), code, verifier)
	if err != nil {
		return SessionResult{}, err
	}
	var result SessionResult
	err = postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, created, err := upsertGithubUser(ctx, tx, q, identity)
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

func upsertGithubUser(ctx context.Context, tx pgx.Tx, q *db.Queries, identity githubIdentity) (db.User, bool, error) {
	githubID := pgInt8(identity.ID)
	avatar := nullableText(identity.AvatarURL)
	name := githubDisplayName(identity)
	user, err := q.GetUserByGithubID(ctx, githubID)
	if err == nil {
		updated, err := q.UpdateGithubProfile(ctx, db.UpdateGithubProfileParams{ID: user.ID, Name: name, AvatarUrl: avatar})
		return updated, false, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return db.User{}, false, err
	}
	user, err = q.GetUserByEmail(ctx, identity.Email)
	if err == nil {
		linked, err := linkGithubUser(ctx, tx, q, user, githubID, avatar)
		return linked, false, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return db.User{}, false, err
	}
	return createGithubUser(ctx, tx, q, identity, name, githubID, avatar)
}

func createGithubUser(ctx context.Context, tx pgx.Tx, q *db.Queries, identity githubIdentity, name string, githubID pgtype.Int8, avatar pgtype.Text) (db.User, bool, error) {
	nested, err := tx.Begin(ctx)
	if err != nil {
		return db.User{}, false, err
	}
	created, err := db.New(nested).CreateGithubUser(ctx, db.CreateGithubUserParams{
		Email:     identity.Email,
		Name:      name,
		AvatarUrl: avatar,
		GithubID:  githubID,
	})
	if err == nil {
		if err = nested.Commit(ctx); err != nil {
			return db.User{}, false, err
		}
		return created, true, nil
	}
	_ = nested.Rollback(ctx)
	if isUniqueViolation(err, "users_github_id_key") {
		existing, err := q.GetUserByGithubID(ctx, githubID)
		return existing, false, err
	}
	if isUniqueViolation(err, "users_email_key") {
		user, findErr := q.GetUserByEmail(ctx, identity.Email)
		if findErr != nil {
			return db.User{}, false, findErr
		}
		linked, err := linkGithubUser(ctx, tx, q, user, githubID, avatar)
		return linked, false, err
	}
	return db.User{}, false, err
}

// linkGithubUser attaches a GitHub identity to an account found by email.
// GitHub verified the email, but password signup did not. The link removes the password
// and ends every existing session, so only the verified owner keeps access.
func linkGithubUser(ctx context.Context, tx pgx.Tx, q *db.Queries, user db.User, githubID pgtype.Int8, avatar pgtype.Text) (db.User, error) {
	linked, err := q.LinkGithubUser(ctx, db.LinkGithubUserParams{ID: user.ID, GithubID: githubID, AvatarUrl: avatar})
	if err != nil {
		return db.User{}, err
	}
	revoked, err := q.RevokeUserSessions(ctx, user.ID)
	if err != nil {
		return db.User{}, err
	}
	for _, sid := range revoked {
		if err = events.Publish(ctx, tx, sessionRevokedChannel, apigen.SessionRevokedEvent{
			Sid:  uuidFrom(sid),
			Type: apigen.SessionRevokedEventTypeSessionRevoked,
		}); err != nil {
			return db.User{}, err
		}
	}
	return linked, nil
}

func (s *Service) githubRedirectURI() string {
	return strings.TrimRight(s.cfg.APIPublicURL, "/") + "/api/auth/github/callback"
}

func (s *Service) callbackRedirectURL() string {
	return strings.TrimRight(s.cfg.PublicURL, "/") + "/auth/callback?next=/"
}

func randomURLToken() (string, error) {
	raw := make([]byte, oauthStateBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func parseOAuthStateCookie(value string) (string, string, bool) {
	state, verifier, ok := strings.Cut(value, ".")
	if !ok || state == "" || verifier == "" {
		return "", "", false
	}
	return state, verifier, true
}

func oauthStateCookieValue(value string) string {
	return oauthStateCookieName + "=" + value +
		"; Path=" + oauthStateCookiePath +
		"; Max-Age=" + strconv.Itoa(oauthStateTTL) +
		"; HttpOnly; Secure; SameSite=Lax"
}

func clearOAuthStateCookie() string {
	return oauthStateCookieName + "=; Path=" + oauthStateCookiePath + "; Max-Age=0; HttpOnly; Secure; SameSite=Lax"
}

func githubDisplayName(identity githubIdentity) string {
	if name := strings.TrimSpace(identity.Name); name != "" {
		return name
	}
	if identity.Login != "" {
		return identity.Login
	}
	local, _, _ := strings.Cut(identity.Email, "@")
	return local
}

func pgInt8(value int64) pgtype.Int8 {
	return pgtype.Int8{Int64: value, Valid: true}
}

func nullableText(value string) pgtype.Text {
	return pgtype.Text{String: value, Valid: value != ""}
}
