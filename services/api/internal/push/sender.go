package push

import (
	"context"
	"crypto/ecdsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/push/db"
)

// Message is the payload that src/sw.ts in the web app reads. It must not hold board names or
// comment text, because a notification stays on screen after the person signs out.
type Message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
}

// Enqueue adds a push for every device of the person to the caller's transaction.
// The relay sends it after commit. A person with no devices adds no row.
func Enqueue(ctx context.Context, tx pgx.Tx, userID uuid.UUID, message Message) error {
	payload, err := json.Marshal(message)
	if err != nil {
		return fmt.Errorf("encode push: %w", err)
	}
	if _, err = db.New(tx).EnqueuePush(ctx, db.EnqueuePushParams{UserID: pgtype.UUID{Bytes: userID, Valid: true}, Payload: payload}); err != nil {
		return fmt.Errorf("enqueue push: %w", err)
	}
	return nil
}

// Sender delivers queued pushes with VAPID. A nil Sender means push is off.
type Sender struct {
	pool      *pgxpool.Pool
	logger    *slog.Logger
	options   webpush.Options
	publicKey string
}

// NewSender returns nil when key is nil. Subject is the public URL that push services can contact.
func NewSender(pool *pgxpool.Pool, logger *slog.Logger, key *ecdsa.PrivateKey, subject string, client *http.Client) (*Sender, error) {
	if key == nil {
		return nil, nil
	}
	private, err := key.ECDH()
	if err != nil {
		return nil, fmt.Errorf("vapid key: %w", err)
	}
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	// A push service answers directly. A redirect could lead to an internal address, so none is followed.
	guarded := *client
	guarded.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	publicKey := base64.RawURLEncoding.EncodeToString(private.PublicKey().Bytes())
	return &Sender{
		pool:      pool,
		logger:    logger,
		publicKey: publicKey,
		options: webpush.Options{
			HTTPClient:      &guarded,
			Subscriber:      subject,
			TTL:             int((12 * time.Hour).Seconds()),
			Urgency:         webpush.UrgencyNormal,
			VAPIDPublicKey:  publicKey,
			VAPIDPrivateKey: base64.RawURLEncoding.EncodeToString(private.Bytes()),
		},
	}, nil
}

// PublicKey is the application server key that a browser needs to subscribe.
func (s *Sender) PublicKey() string { return s.publicKey }

// Deliver sends one payload to every device of the person in target.
// It returns an error only for failures that a retry can fix.
func (s *Sender) Deliver(ctx context.Context, target string, payload []byte) error {
	userID, err := uuid.Parse(target)
	if err != nil {
		return fmt.Errorf("push target: %w", err)
	}
	queries := db.New(s.pool)
	subscriptions, err := queries.ListSubscriptions(ctx, pgtype.UUID{Bytes: userID, Valid: true})
	if err != nil {
		return err
	}
	var retry error
	for _, subscription := range subscriptions {
		if err = s.send(ctx, queries, subscription, payload); err != nil {
			retry = errors.Join(retry, err)
		}
	}
	return retry
}

func (s *Sender) send(ctx context.Context, queries *db.Queries, subscription db.ListSubscriptionsRow, payload []byte) error {
	if CheckEndpoint(subscription.Endpoint) != nil {
		return queries.DeleteSubscriptionByID(ctx, subscription.ID)
	}
	response, err := webpush.SendNotificationWithContext(ctx, payload, &webpush.Subscription{
		Endpoint: subscription.Endpoint,
		Keys:     webpush.Keys{P256dh: subscription.P256dh, Auth: subscription.Auth},
	}, &s.options)
	if err != nil {
		return fmt.Errorf("push send: %w", err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	_ = response.Body.Close()
	switch status := response.StatusCode; {
	case status >= 200 && status < 300:
		return nil
	case status == http.StatusNotFound || status == http.StatusGone:
		// The browser dropped the subscription, so it can never receive a push again.
		return queries.DeleteSubscriptionByID(ctx, subscription.ID)
	case status == http.StatusTooManyRequests || status >= 500:
		return fmt.Errorf("push service returned %d", status)
	default:
		s.logger.WarnContext(ctx, "push service rejected a push", slog.Int("status", status))
		return nil
	}
}
