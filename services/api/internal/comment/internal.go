package comment

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/comment/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

// CreateInternalThread lets the internal worker API create AI-authored threads without a role check.
// The body comes from a model that reads board text, so board content could steer it into
// mention syntax. Mentions become plain text and notify nobody.
func (s *Service) CreateInternalThread(ctx context.Context, boardID, authorID uuid.UUID, input apigen.ThreadInput) (apigen.Thread, error) {
	input.Body = StripMentions(input.Body)
	return s.createThread(ctx, boardID, authorID, input)
}

// DeleteInternalThread removes an AI-authored thread and its comments for every viewer.
func (s *Service) DeleteInternalThread(ctx context.Context, threadID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		thread, err := q.DeleteThread(ctx, pgUUID(threadID))
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.ThreadNotFound()
		}
		if err != nil {
			return err
		}
		boardID := uuid.UUID(thread.BoardID.Bytes)
		return events.Publish(ctx, tx, events.BoardChannel(boardID), apigen.ThreadUpdatedEvent{
			Type:     apigen.ThreadUpdated,
			BoardId:  boardID,
			ThreadId: threadID,
		})
	})
}
