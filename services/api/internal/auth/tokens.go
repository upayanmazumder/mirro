package auth

import (
	"crypto/ed25519"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const tokenIssuer = "mirro"

type tokenClaims struct {
	SessionID string `json:"sid"`
	jwt.RegisteredClaims
}

type Tokens struct {
	private ed25519.PrivateKey
	publics []ed25519.PublicKey
	ttl     time.Duration
	now     func() time.Time
}

func NewTokens(private ed25519.PrivateKey, previous ed25519.PublicKey, ttl time.Duration, now func() time.Time) *Tokens {
	publics := []ed25519.PublicKey{private.Public().(ed25519.PublicKey)}
	if len(previous) > 0 {
		publics = append(publics, previous)
	}
	if now == nil {
		now = time.Now
	}
	return &Tokens{private: private, publics: publics, ttl: ttl, now: now}
}

func (t *Tokens) Sign(userID, sessionID uuid.UUID) (string, time.Time, error) {
	now := t.now()
	expires := now.Add(t.ttl)
	claims := tokenClaims{
		SessionID: sessionID.String(),
		Issuer:    tokenIssuer,
		Subject:   userID.String(),
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(expires),
	}
	signed, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(t.private)
	if err != nil {
		return "", time.Time{}, err
	}
	return signed, expires, nil
}

func (t *Tokens) Verify(raw string) (Identity, error) {
	claims, err := t.verifyWith(raw, t.publics[0])
	if err != nil && len(t.publics) > 1 && !errors.Is(err, jwt.ErrTokenExpired) {
		claims, err = t.verifyWith(raw, t.publics[1])
	}
	if err != nil {
		if errors.Is(err, jwt.ErrTokenExpired) {
			return Identity{}, apperr.TokenExpired()
		}
		return Identity{}, apperr.Unauthenticated()
	}
	userID, err := uuid.Parse(claims.Subject)
	if err != nil {
		return Identity{}, apperr.Unauthenticated()
	}
	sessionID, err := uuid.Parse(claims.SessionID)
	if err != nil {
		return Identity{}, apperr.Unauthenticated()
	}
	return Identity{UserID: userID, SessionID: sessionID}, nil
}

func (t *Tokens) verifyWith(raw string, public ed25519.PublicKey) (*tokenClaims, error) {
	claims := &tokenClaims{}
	_, err := jwt.ParseWithClaims(raw, claims, func(*jwt.Token) (any, error) {
		return public, nil
	}, jwt.WithValidMethods([]string{jwt.SigningMethodEdDSA.Alg()}), jwt.WithIssuer(tokenIssuer), jwt.WithExpirationRequired(), jwt.WithIssuedAt(), jwt.WithTimeFunc(t.now))
	if err != nil {
		return nil, err
	}
	return claims, nil
}
