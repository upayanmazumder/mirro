package auth

import (
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func TestTokensSignVerifyAndRotation(t *testing.T) {
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	clock := func() time.Time { return now }
	tokens := NewTokens(private, nil, 10*time.Minute, clock)
	userID, sessionID := uuid.New(), uuid.New()
	raw, expires, err := tokens.Sign(userID, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if !expires.Equal(now.Add(10 * time.Minute)) {
		t.Fatalf("expires %v", expires)
	}
	identity, err := tokens.Verify(raw)
	if err != nil || identity.UserID != userID || identity.SessionID != sessionID {
		t.Fatalf("identity=%+v err=%v", identity, err)
	}
	oldPublic, oldPrivate, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	rotated := NewTokens(private, oldPublic, 10*time.Minute, clock)
	if _, err = rotated.Verify(raw); err != nil {
		t.Fatal(err)
	}
	oldTokens := NewTokens(oldPrivate, nil, 10*time.Minute, clock)
	oldRaw, _, err := oldTokens.Sign(userID, sessionID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tokens.Verify(oldRaw); !isCode(err, "unauthenticated") {
		t.Fatalf("wrong key err=%v", err)
	}
	if _, err = rotated.Verify(oldRaw); err != nil {
		t.Fatal("previous public key rejected")
	}
	now = now.Add(11 * time.Minute)
	if _, err = tokens.Verify(raw); !isCode(err, "token_expired") {
		t.Fatalf("expired err=%v", err)
	}
	if _, err = tokens.Verify("not.a.jwt"); !isCode(err, "unauthenticated") {
		t.Fatalf("malformed err=%v", err)
	}
}

func TestTokensRejectsInvalidClaims(t *testing.T) {
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	tokens := NewTokens(private, nil, 10*time.Minute, func() time.Time { return now })
	for name, claims := range map[string]tokenClaims{
		"bad-subject":    {SessionID: uuid.NewString(), RegisteredClaims: jwt.RegisteredClaims{Issuer: tokenIssuer, Subject: "nope", IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute))}},
		"bad-session":    {SessionID: "nope", RegisteredClaims: jwt.RegisteredClaims{Issuer: tokenIssuer, Subject: uuid.NewString(), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute))}},
		"wrong-issuer":   {SessionID: uuid.NewString(), RegisteredClaims: jwt.RegisteredClaims{Issuer: "other", Subject: uuid.NewString(), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Minute))}},
		"missing-expiry": {SessionID: uuid.NewString(), RegisteredClaims: jwt.RegisteredClaims{Issuer: tokenIssuer, Subject: uuid.NewString(), IssuedAt: jwt.NewNumericDate(now)}},
	} {
		t.Run(name, func(t *testing.T) {
			raw, signErr := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(private)
			if signErr != nil {
				t.Fatal(signErr)
			}
			if _, verifyErr := tokens.Verify(raw); !isCode(verifyErr, "unauthenticated") && !isCode(verifyErr, "token_expired") {
				t.Fatalf("err=%v", verifyErr)
			}
		})
	}
}

func isCode(err error, code string) bool {
	if err == nil {
		return false
	}
	var domain *apperr.Error
	return errors.As(err, &domain) && domain.Code == code
}
