package auth

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

type Identity struct {
	UserID     uuid.UUID
	SessionID  uuid.UUID
	APITokenID uuid.UUID
}

type (
	identityKey struct{}
	requestKey  struct{}
)

func WithIdentity(ctx context.Context, identity Identity) context.Context {
	return context.WithValue(ctx, identityKey{}, identity)
}

func IdentityFrom(ctx context.Context) (Identity, bool) {
	identity, ok := ctx.Value(identityKey{}).(Identity)
	return identity, ok
}

func RequireIdentity(ctx context.Context) (Identity, error) {
	identity, ok := IdentityFrom(ctx)
	if !ok {
		return Identity{}, apperr.Unauthenticated()
	}
	return identity, nil
}

func WithRequest(ctx context.Context, r *http.Request) context.Context {
	return context.WithValue(ctx, requestKey{}, r)
}

func RequestFrom(ctx context.Context) (*http.Request, bool) {
	r, ok := ctx.Value(requestKey{}).(*http.Request)
	return r, ok
}
