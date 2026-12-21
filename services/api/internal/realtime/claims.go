package realtime

import (
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/authz"
)

const ticketLifetime = 60 * time.Second

var userColors = []string{"#3355FF", "#C62F3B", "#0F766E", "#7C3AED", "#B45309", "#DB2777", "#2563EB", "#15803D"}

type ticketClaims struct {
	Sub   string   `json:"sub"`
	Sid   string   `json:"sid"`
	Bid   *string  `json:"bid"`
	Caps  []string `json:"caps"`
	Name  string   `json:"name"`
	Color string   `json:"color"`
	Scope string   `json:"scope"`
	Exp   int64    `json:"exp"`
	Jti   string   `json:"jti"`
}

func (c ticketClaims) GetExpirationTime() (*jwt.NumericDate, error) {
	return jwt.NewNumericDate(time.Unix(c.Exp, 0)), nil
}

func (c ticketClaims) GetIssuedAt() (*jwt.NumericDate, error)  { return nil, nil }
func (c ticketClaims) GetNotBefore() (*jwt.NumericDate, error) { return nil, nil }
func (c ticketClaims) GetIssuer() (string, error)              { return "", nil }
func (c ticketClaims) GetSubject() (string, error)             { return c.Sub, nil }
func (c ticketClaims) GetAudience() (jwt.ClaimStrings, error)  { return nil, nil }

func signTicket(secret string, claims ticketClaims) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
}

func capabilityNames(role authz.Role) []string {
	capabilities := authz.Capabilities(role)
	names := make([]string, len(capabilities))
	for i, capability := range capabilities {
		names[i] = string(capability)
	}
	return names
}

func colorFor(userID uuid.UUID) string {
	return userColors[int(userID[15])%len(userColors)]
}
