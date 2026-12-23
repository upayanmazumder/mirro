package notification

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/notification/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/push"
)

const (
	defaultSort = "-created_at"
	KindMention = "mention"
	KindReply   = "reply"
)

type Service struct {
	pool  *pgxpool.Pool
	codec *pagination.Codec
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec) *Service {
	return &Service{pool: pool, codec: codec}
}

type Notice struct {
	UserID    uuid.UUID
	Kind      string
	BoardID   uuid.UUID
	ThreadID  *uuid.UUID
	CommentID *uuid.UUID
	AIJobID   *uuid.UUID
	ActorID   *uuid.UUID
}

func UserChannel(userID uuid.UUID) string {
	return fmt.Sprintf("mirro:user:%s:notifications", userID)
}

// Notify records a notification and its socket event in the caller's transaction.
func Notify(ctx context.Context, tx pgx.Tx, item Notice) (apigen.Notification, error) {
	row, err := db.New(tx).InsertNotification(ctx, db.InsertNotificationParams{
		UserID:    pgUUID(item.UserID),
		Kind:      item.Kind,
		BoardID:   pgUUID(item.BoardID),
		ThreadID:  optionalUUID(item.ThreadID),
		CommentID: optionalUUID(item.CommentID),
		AiJobID:   optionalUUID(item.AIJobID),
		ActorID:   optionalUUID(item.ActorID),
	})
	if err != nil {
		return apigen.Notification{}, err
	}
	names, err := db.New(tx).GetNotificationNames(ctx, row.ID)
	if err != nil {
		return apigen.Notification{}, err
	}
	notice := fromRow(row, names.BoardName, names.ActorName)
	event := apigen.NotificationCreatedEvent{Type: apigen.NotificationCreated, Notification: notice}
	if err = events.Publish(ctx, tx, UserChannel(item.UserID), event); err != nil {
		return apigen.Notification{}, err
	}
	// events.Publish already wakes the relay, so the push row needs no second signal.
	if err = push.Enqueue(ctx, tx, item.UserID, pushMessage(item)); err != nil {
		return apigen.Notification{}, err
	}
	return notice, nil
}

// pushMessage leaves out names and comment text, because a system notification stays on
// screen after sign-out and can show on a locked device.
func pushMessage(item Notice) push.Message {
	body := "You have a new notification in Mirro."
	switch item.Kind {
	case KindMention:
		body = "Someone mentioned you in a comment."
	case KindReply:
		body = "Someone replied in a comment thread."
	}
	target := "/b/" + item.BoardID.String()
	if item.ThreadID != nil {
		target += "?thread=" + item.ThreadID.String()
	}
	return push.Message{Title: "Mirro", Body: body, URL: target, Tag: "board-" + item.BoardID.String()}
}

func (s *Service) List(ctx context.Context, userID uuid.UUID, params apigen.ListNotificationsParams) (apigen.NotificationList, error) {
	sort := defaultSort
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != defaultSort {
		return apigen.NotificationList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.NotificationList{}, err
	}
	limit := limitOrDefault(params.Limit)
	unreadOnly := params.Unread != nil && *params.Unread
	rows, err := db.New(s.pool).ListNotificationsByCreatedDesc(ctx, db.ListNotificationsByCreatedDescParams{
		UserID:     pgUUID(userID),
		UnreadOnly: unreadOnly,
		CursorKey:  cursorKey,
		CursorID:   cursorID,
		Limit:      limit + 1,
	})
	if err != nil {
		return apigen.NotificationList{}, err
	}
	items, next, err := s.paginate(rows, limit, sort)
	if err != nil {
		return apigen.NotificationList{}, err
	}
	return apigen.NotificationList{Items: items, NextCursor: next}, nil
}

func (s *Service) MarkRead(ctx context.Context, userID uuid.UUID, ids []openapi_types.UUID) error {
	if len(ids) == 0 {
		return validationError("ids", "out_of_range")
	}
	converted := make([]pgtype.UUID, len(ids))
	for i, id := range ids {
		converted[i] = pgUUID(id)
	}
	_, err := db.New(s.pool).MarkNotificationsRead(ctx, db.MarkNotificationsReadParams{UserID: pgUUID(userID), Column2: converted})
	if err != nil {
		return err
	}
	return nil
}

func (s *Service) decodeCursor(raw *string, sort string) (string, pgtype.UUID, error) {
	if raw == nil || *raw == "" {
		return "", pgtype.UUID{}, nil
	}
	cursor, err := s.codec.Decode(*raw, sort)
	if err != nil {
		return "", pgtype.UUID{}, err
	}
	key, ok := cursor.Key.(string)
	if !ok {
		return "", pgtype.UUID{}, apperr.InvalidCursor()
	}
	return key, pgtype.UUID{Bytes: cursor.ID, Valid: true}, nil
}

func (s *Service) paginate(rows []db.ListNotificationsByCreatedDescRow, limit int32, sort string) ([]apigen.Notification, *string, error) {
	var next *string
	if len(rows) > int(limit) {
		rows = rows[:limit]
		last := rows[len(rows)-1].Notification
		encoded, err := s.codec.Encode(pagination.Cursor{
			Sort: sort,
			Key:  last.CreatedAt.Time.UTC().Format(time.RFC3339Nano),
			ID:   uuid.UUID(last.ID.Bytes),
		})
		if err != nil {
			return nil, nil, err
		}
		next = &encoded
	}
	items := make([]apigen.Notification, len(rows))
	for i, row := range rows {
		items[i] = fromRow(row.Notification, row.BoardName, row.ActorName)
	}
	return items, next, nil
}

func fromRow(row db.Notification, boardName string, actorName pgtype.Text) apigen.Notification {
	var actor *string
	if actorName.Valid {
		actor = &actorName.String
	}
	return apigen.Notification{
		BoardName: boardName,
		ActorName: actor,
		Id:        uuid.UUID(row.ID.Bytes),
		Kind:      apigen.NotificationKind(row.Kind),
		BoardId:   uuid.UUID(row.BoardID.Bytes),
		ThreadId:  uuidPointer(row.ThreadID),
		CommentId: uuidPointer(row.CommentID),
		AiJobId:   uuidPointer(row.AiJobID),
		ActorId:   uuidPointer(row.ActorID),
		ReadAt:    timePointer(row.ReadAt),
		CreatedAt: row.CreatedAt.Time,
	}
}

func uuidPointer(value pgtype.UUID) *openapi_types.UUID {
	if !value.Valid {
		return nil
	}
	id := uuid.UUID(value.Bytes)
	return &id
}

func timePointer(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	t := value.Time
	return &t
}

func optionalUUID(value *uuid.UUID) pgtype.UUID {
	if value == nil {
		return pgtype.UUID{}
	}
	return pgUUID(*value)
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func validationError(field, code string) *apperr.Error {
	domain := apperr.ValidationError()
	domain.Fields = []apperr.FieldError{{Field: field, Code: code}}
	return domain
}

func limitOrDefault(limit *int) int32 {
	if limit == nil {
		return 50
	}
	value := *limit
	if value < 1 || value > 200 {
		return 50
	}
	return int32(value)
}
