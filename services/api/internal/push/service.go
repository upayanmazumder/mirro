package push

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/push/db"
)

type Service struct {
	pool   *pgxpool.Pool
	sender *Sender
}

// NewService takes a nil sender when push is off.
func NewService(pool *pgxpool.Pool, sender *Sender) *Service {
	return &Service{pool: pool, sender: sender}
}

func (s *Service) Config() apigen.PushConfig {
	if s.sender == nil {
		return apigen.PushConfig{Enabled: false}
	}
	key := s.sender.PublicKey()
	return apigen.PushConfig{Enabled: true, PublicKey: &key}
}

func (s *Service) Subscribe(ctx context.Context, userID uuid.UUID, input apigen.PushSubscriptionInput) error {
	if s.sender == nil {
		return apperr.ServiceUnavailable()
	}
	if CheckEndpoint(input.Endpoint) != nil {
		return validationError("endpoint")
	}
	if field, ok := checkKeys(input.Keys.P256dh, input.Keys.Auth); !ok {
		return validationError(field)
	}
	return db.New(s.pool).UpsertSubscription(ctx, db.UpsertSubscriptionParams{
		UserID:   pgUUID(userID),
		Endpoint: input.Endpoint,
		P256dh:   input.Keys.P256dh,
		Auth:     input.Keys.Auth,
	})
}

func (s *Service) Unsubscribe(ctx context.Context, userID uuid.UUID, endpoint string) error {
	return db.New(s.pool).DeleteSubscription(ctx, db.DeleteSubscriptionParams{UserID: pgUUID(userID), Endpoint: endpoint})
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func validationError(field string) *apperr.Error {
	domain := apperr.ValidationError()
	domain.Fields = []apperr.FieldError{{Field: field, Code: "invalid_format"}}
	return domain
}
