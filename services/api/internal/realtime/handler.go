package realtime

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/realtime/db"
)

type Authorizer interface {
	Authorize(ctx context.Context, userID, boardID uuid.UUID, capability authz.Capability) (authz.Role, error)
}

type Handler struct {
	pool       *pgxpool.Pool
	authorizer Authorizer
	secret     string
	now        func() time.Time
}

func NewHandler(pool *pgxpool.Pool, authorizer Authorizer, secret string) *Handler {
	return &Handler{pool: pool, authorizer: authorizer, secret: secret, now: time.Now}
}

func (h *Handler) CreateBoardRealtimeTicket(ctx context.Context, request apigen.CreateBoardRealtimeTicketRequestObject) (apigen.CreateBoardRealtimeTicketResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	role, err := h.authorizer.Authorize(ctx, identity.UserID, request.BoardId, authz.BoardRead)
	if err != nil {
		return nil, err
	}
	boardID := request.BoardId.String()
	ticket, err := h.issue(ctx, identity, &boardID, capabilityNames(role), "board")
	if err != nil {
		return nil, err
	}
	return apigen.CreateBoardRealtimeTicket200JSONResponse(ticket), nil
}

func (h *Handler) CreateNotificationRealtimeTicket(ctx context.Context, _ apigen.CreateNotificationRealtimeTicketRequestObject) (apigen.CreateNotificationRealtimeTicketResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	ticket, err := h.issue(ctx, identity, nil, []string{}, "notifications")
	if err != nil {
		return nil, err
	}
	return apigen.CreateNotificationRealtimeTicket200JSONResponse(ticket), nil
}

func (h *Handler) issue(ctx context.Context, identity auth.Identity, boardID *string, caps []string, scope string) (apigen.RealtimeTicket, error) {
	name, err := db.New(h.pool).GetUserProfile(ctx, pgtype.UUID{Bytes: identity.UserID, Valid: true})
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.RealtimeTicket{}, apperr.UserNotFound()
	}
	if err != nil {
		return apigen.RealtimeTicket{}, err
	}
	expires := h.now().UTC().Add(ticketLifetime).Truncate(time.Second)
	claims := ticketClaims{
		Sub:   identity.UserID.String(),
		Sid:   identity.SessionID.String(),
		Bid:   boardID,
		Caps:  caps,
		Name:  name,
		Color: colorFor(identity.UserID),
		Scope: scope,
		Exp:   expires.Unix(),
		Jti:   uuid.NewString(),
	}
	ticket, err := signTicket(h.secret, claims)
	if err != nil {
		return apigen.RealtimeTicket{}, err
	}
	return apigen.RealtimeTicket{Ticket: ticket, ExpiresAt: expires}, nil
}
