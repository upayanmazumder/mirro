package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"log/slog"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
)

const (
	dummyPasswordHash = "$argon2id$v=19$m=65536,t=3,p=2$6PwZjKefdMeouGdKi9xelw$nmxCl6+EkWoyoJK1pgfqBev+g4wvfHeVgkIbM8Q3aig" //nolint:gosec // Fixed dummy hash only equalizes login timing for unknown accounts.
	signupPath        = "/api/auth/signup"
	loginLimit        = 10
	loginWindow       = 10 * time.Minute
	knownAddressTTL   = 30 * 24 * time.Hour
	signupIPLimit     = 60
	signupWindow      = time.Minute
)

type RequestMeta struct {
	UserAgent, IP, IdempotencyKey string
	RequestHash                   []byte
}

type SessionResult struct {
	Session      apigen.Session
	RefreshToken string
	Replayed     bool
	Created      bool
}

type Service struct {
	cfg     config.Config
	store   *Store
	tokens  *Tokens
	limiter *ratelimit.Limiter
	github  *githubClient
	google  *googleClient
	hashing *hashGate
	now     func() time.Time
}

func NewService(cfg config.Config, store *Store, limiter *ratelimit.Limiter) (*Service, error) {
	if len(cfg.AccessTokenKey) == 0 {
		return nil, errors.New("missing access token key")
	}
	service := &Service{cfg: cfg, store: store, limiter: limiter, hashing: defaultHashGate(), now: time.Now, github: newGithubClient(cfg.GithubClientID, cfg.GithubClientSecret), google: newGoogleClient(cfg.GoogleClientID, cfg.GoogleClientSecret)}
	service.tokens = NewTokens(cfg.AccessTokenKey, cfg.AccessTokenPreviousPublicKey, cfg.AccessTokenTTL, func() time.Time { return service.now() })
	return service, nil
}

func (s *Service) Login(ctx context.Context, input apigen.LoginInput, meta RequestMeta) (SessionResult, error) {
	email := string(input.Email)
	if err := s.checkLoginLimit(ctx, meta.IP, email); err != nil {
		return SessionResult{}, err
	}
	user, err := db.New(s.store.pool).GetUserByEmail(ctx, email)
	if errors.Is(err, pgx.ErrNoRows) {
		if err = s.burnPassword(ctx, input.Password); err != nil {
			return SessionResult{}, err
		}
		return SessionResult{}, apperr.InvalidCredentials()
	}
	if err != nil {
		return SessionResult{}, err
	}
	if !user.PasswordHash.Valid {
		if err = s.burnPassword(ctx, input.Password); err != nil {
			return SessionResult{}, err
		}
		return SessionResult{}, apperr.InvalidCredentials()
	}
	valid, err := s.hashing.verify(ctx, input.Password, user.PasswordHash.String)
	if err != nil {
		return SessionResult{}, err
	}
	if !valid {
		return SessionResult{}, apperr.InvalidCredentials()
	}
	var result SessionResult
	err = postgres.InTx(ctx, s.store.pool, func(tx pgx.Tx) error {
		session, refresh, err := s.createSession(ctx, db.New(tx), user, meta)
		if err != nil {
			return err
		}
		result = SessionResult{Session: session, RefreshToken: refresh}
		return nil
	})
	if err != nil {
		return SessionResult{}, err
	}
	s.rememberAddress(ctx, email, meta.IP)
	return result, nil
}

// rememberAddress records an address where the account signed in, so the per-email limit
// skips it. Failed guesses from elsewhere then cannot lock the owner out of their usual address.
func (s *Service) rememberAddress(ctx context.Context, email, ip string) {
	if ip == "" {
		return
	}
	if err := s.limiter.Remember(ctx, "login-known", strings.ToLower(email), ip, knownAddressTTL); err != nil {
		slog.WarnContext(ctx, "remember login address", "error", err)
	}
}

func (s *Service) checkLoginLimit(ctx context.Context, ip, email string) error {
	if ip == "" {
		ip = "unknown"
	}
	ipAllowed, err := s.limiter.Allow(ctx, "login-ip", ip, loginLimit, loginWindow)
	if err != nil {
		return err
	}
	if !ipAllowed {
		return apperr.RateLimited()
	}
	known, err := s.limiter.Knows(ctx, "login-known", strings.ToLower(email), ip)
	if err != nil || known {
		return err
	}
	emailAllowed, err := s.limiter.Allow(ctx, "login-email", strings.ToLower(email), loginLimit, loginWindow)
	if err != nil {
		return err
	}
	if !emailAllowed {
		return apperr.RateLimited()
	}
	return nil
}

func (s *Service) checkSignupLimit(ctx context.Context, ip string) error {
	if ip == "" {
		ip = "unknown"
	}
	allowed, err := s.limiter.Allow(ctx, "signup-ip", ip, signupIPLimit, signupWindow)
	if err != nil {
		return err
	}
	if !allowed {
		return apperr.RateLimited()
	}
	return nil
}

func (s *Service) burnPassword(ctx context.Context, password string) error {
	_, err := s.hashing.verify(ctx, password, dummyPasswordHash)
	return err
}

func (s *Service) createSession(ctx context.Context, q *db.Queries, user db.User, meta RequestMeta) (apigen.Session, string, error) {
	now := s.now()
	sessionExpiry := now.Add(sessionLifetime)
	session, err := q.CreateSession(ctx, db.CreateSessionParams{
		UserID:    user.ID,
		ExpiresAt: pgTime(sessionExpiry),
		UserAgent: truncateUserAgent(meta.UserAgent),
		Ip:        meta.IP,
	})
	if err != nil {
		return apigen.Session{}, "", err
	}
	refresh, err := s.newRefreshToken()
	if err != nil {
		return apigen.Session{}, "", err
	}
	expires := refreshExpiry(now, sessionExpiry, s.cfg.RefreshTokenTTL)
	if _, err = q.CreateRefreshToken(ctx, db.CreateRefreshTokenParams{SessionID: session.ID, TokenHash: hashToken(refresh), ExpiresAt: pgTime(expires)}); err != nil {
		return apigen.Session{}, "", err
	}
	access, accessExpiry, err := s.tokens.Sign(uuidFrom(user.ID), uuidFrom(session.ID))
	if err != nil {
		return apigen.Session{}, "", err
	}
	return apigen.Session{AccessToken: access, ExpiresAt: accessExpiry, User: userResponse(user)}, refresh, nil
}

func (s *Service) newRefreshToken() (string, error) {
	raw := make([]byte, refreshTokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return refreshTokenPrefix + base64.RawURLEncoding.EncodeToString(raw), nil
}

func hashToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

func refreshExpiry(now, sessionExpires time.Time, ttl time.Duration) time.Time {
	expires := now.Add(ttl)
	if expires.After(sessionExpires) {
		return sessionExpires
	}
	return expires
}

func truncateUserAgent(value string) string {
	value = strings.ToValidUTF8(value, "")
	if len(value) > 512 {
		return value[:512]
	}
	return value
}

func userResponse(user db.User) apigen.User {
	return apigen.User{
		Id:        uuidFrom(user.ID),
		Email:     types.Email(user.Email),
		Name:      user.Name,
		AvatarUrl: httpsAvatar(user.AvatarUrl),
	}
}

func httpsAvatar(value pgtype.Text) *string {
	if !value.Valid {
		return nil
	}
	parsed, err := url.Parse(value.String)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return nil
	}
	avatar := value.String
	return &avatar
}

func (s *Service) originAllowed(origin string) bool {
	if origin == "" {
		return false
	}
	if slices.Contains(s.cfg.AllowedOrigins, origin) {
		return true
	}
	return s.cfg.AllowedOriginPattern != nil && s.cfg.AllowedOriginPattern.MatchString(origin)
}
