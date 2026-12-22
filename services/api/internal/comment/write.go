package comment

import (
	"context"
	"errors"
	"fmt"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/comment/db"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

const maxBodyLength = 4000

func (s *Service) CreateThread(ctx context.Context, boardID, actorID uuid.UUID, input apigen.ThreadInput) (apigen.Thread, error) {
	return s.createThread(ctx, boardID, actorID, input)
}

func (s *Service) createThread(ctx context.Context, boardID, authorID uuid.UUID, input apigen.ThreadInput) (apigen.Thread, error) {
	var thread db.CommentThread
	var comment db.Comment
	var authors map[uuid.UUID]apigen.CommentAuthor
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		var err error
		thread, err = q.CreateThread(ctx, db.CreateThreadParams{
			BoardID:   pgUUID(boardID),
			ObjectID:  textValue(input.ObjectId),
			AnchorX:   float64(input.AnchorX),
			AnchorY:   float64(input.AnchorY),
			CreatedBy: pgUUID(authorID),
		})
		if err != nil {
			return err
		}
		comment, err = insertComment(ctx, tx, q, boardID, uuid.UUID(thread.ID.Bytes), authorID, input.Body, false)
		if err != nil {
			return err
		}
		authors, err = loadAuthors(ctx, q, []db.CommentThread{thread}, []db.Comment{comment})
		return err
	})
	if err != nil {
		return apigen.Thread{}, err
	}
	return threadResponse(thread, []db.Comment{comment}, authors), nil
}

func (s *Service) CreateComment(ctx context.Context, threadID, boardID, actorID uuid.UUID, body string) (apigen.Comment, error) {
	var comment db.Comment
	var authors map[uuid.UUID]apigen.CommentAuthor
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if _, err := q.GetThreadForBoard(ctx, db.GetThreadForBoardParams{ID: pgUUID(threadID), BoardID: pgUUID(boardID)}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return apperr.ThreadNotFound()
			}
			return err
		}
		var err error
		comment, err = insertComment(ctx, tx, q, boardID, threadID, actorID, body, true)
		if err != nil {
			return err
		}
		authors, err = loadAuthors(ctx, q, nil, []db.Comment{comment})
		return err
	})
	if err != nil {
		return apigen.Comment{}, err
	}
	return commentResponse(comment, authors), nil
}

func insertComment(ctx context.Context, tx pgx.Tx, q *db.Queries, boardID, threadID, actorID uuid.UUID, body string, notifyReplies bool) (db.Comment, error) {
	if err := validateBody(body); err != nil {
		return db.Comment{}, err
	}
	mentioned, err := boardReaders(ctx, q, boardID, ParseMentions(body))
	if err != nil {
		return db.Comment{}, err
	}
	comment, err := q.CreateComment(ctx, db.CreateCommentParams{
		ThreadID: pgUUID(threadID),
		AuthorID: pgUUID(actorID),
		Body:     body,
		Column4:  pgUUIDs(mentioned),
	})
	if err != nil {
		return db.Comment{}, err
	}
	commentID := uuid.UUID(comment.ID.Bytes)
	if err = notifyUsers(ctx, tx, notification.KindMention, boardID, threadID, commentID, actorID, mentioned); err != nil {
		return db.Comment{}, err
	}
	if notifyReplies {
		participants, err := q.ThreadParticipants(ctx, pgUUID(threadID))
		if err != nil {
			return db.Comment{}, err
		}
		mentionedSet := make(map[uuid.UUID]struct{}, len(mentioned))
		for _, id := range mentioned {
			mentionedSet[id] = struct{}{}
		}
		replies := make([]uuid.UUID, 0, len(participants))
		for _, participant := range participants {
			id := uuid.UUID(participant.Bytes)
			if id == actorID {
				continue
			}
			if _, ok := mentionedSet[id]; ok {
				continue
			}
			replies = append(replies, id)
		}
		// Earlier participants may have lost access to the board since they wrote.
		if replies, err = boardReaders(ctx, q, boardID, replies); err != nil {
			return db.Comment{}, err
		}
		if err = notifyUsers(ctx, tx, notification.KindReply, boardID, threadID, commentID, actorID, replies); err != nil {
			return db.Comment{}, err
		}
	}
	err = events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.CommentCreatedEvent{
		Type:      apigen.CommentCreated,
		BoardId:   boardID,
		ThreadId:  threadID,
		CommentId: commentID,
	})
	if err != nil {
		return db.Comment{}, err
	}
	return comment, nil
}

func (s *Service) UpdateComment(ctx context.Context, commentID, boardID, actorID uuid.UUID, body string) (apigen.Comment, error) {
	var updated db.Comment
	var authors map[uuid.UUID]apigen.CommentAuthor
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		row, err := q.GetCommentForWrite(ctx, pgUUID(commentID))
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.CommentNotFound()
		}
		if err != nil {
			return err
		}
		if uuid.UUID(row.BoardID.Bytes) != boardID || row.DeletedAt.Valid {
			return apperr.CommentNotFound()
		}
		if uuid.UUID(row.AuthorID.Bytes) != actorID {
			return apperr.Forbidden()
		}
		if err = validateBody(body); err != nil {
			return err
		}
		mentioned, err := boardReaders(ctx, q, boardID, ParseMentions(body))
		if err != nil {
			return err
		}
		updated, err = q.UpdateComment(ctx, db.UpdateCommentParams{ID: pgUUID(commentID), Body: body, Column3: pgUUIDs(mentioned)})
		if err != nil {
			return err
		}
		authors, err = loadAuthors(ctx, q, nil, []db.Comment{updated})
		if err != nil {
			return err
		}
		previous := uuidSet(row.Mentions)
		added := make([]uuid.UUID, 0, len(mentioned))
		for _, id := range mentioned {
			if _, ok := previous[id]; !ok {
				added = append(added, id)
			}
		}
		threadID := uuid.UUID(row.ThreadID.Bytes)
		if err = notifyUsers(ctx, tx, notification.KindMention, boardID, threadID, commentID, actorID, added); err != nil {
			return err
		}
		return events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.CommentUpdatedEvent{
			Type:      apigen.CommentUpdated,
			BoardId:   boardID,
			ThreadId:  threadID,
			CommentId: commentID,
		})
	})
	if err != nil {
		return apigen.Comment{}, err
	}
	item := commentResponse(updated, authors)
	if err = s.fillReactions(ctx, []*apigen.Comment{&item}, actorID); err != nil {
		return apigen.Comment{}, err
	}
	return item, nil
}

func (s *Service) DeleteComment(ctx context.Context, commentID, boardID, actorID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		row, err := q.GetCommentForWrite(ctx, pgUUID(commentID))
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.CommentNotFound()
		}
		if err != nil {
			return err
		}
		if uuid.UUID(row.BoardID.Bytes) != boardID {
			return apperr.CommentNotFound()
		}
		if uuid.UUID(row.AuthorID.Bytes) != actorID {
			return apperr.Forbidden()
		}
		if row.DeletedAt.Valid {
			return nil
		}
		if _, err = q.SoftDeleteComment(ctx, pgUUID(commentID)); err != nil {
			return err
		}
		return events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.CommentDeletedEvent{
			Type:      apigen.CommentDeleted,
			BoardId:   boardID,
			ThreadId:  uuid.UUID(row.ThreadID.Bytes),
			CommentId: commentID,
		})
	})
}

func (s *Service) ResolveThread(ctx context.Context, threadID, boardID, actorID uuid.UUID, resolved bool) (apigen.Thread, error) {
	var thread db.CommentThread
	var comments []db.Comment
	var authors map[uuid.UUID]apigen.CommentAuthor
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if _, err := q.GetThreadForBoard(ctx, db.GetThreadForBoardParams{ID: pgUUID(threadID), BoardID: pgUUID(boardID)}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return apperr.ThreadNotFound()
			}
			return err
		}
		var err error
		thread, err = q.UpdateThreadResolved(ctx, db.UpdateThreadResolvedParams{ID: pgUUID(threadID), Column2: resolved})
		if err != nil {
			return err
		}
		comments, err = q.ListCommentsByThreadIDs(ctx, []pgtype.UUID{pgUUID(threadID)})
		if err != nil {
			return err
		}
		authors, err = loadAuthors(ctx, q, []db.CommentThread{thread}, comments)
		if err != nil {
			return err
		}
		return events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.ThreadUpdatedEvent{
			Type:     apigen.ThreadUpdated,
			BoardId:  boardID,
			ThreadId: threadID,
		})
	})
	if err != nil {
		return apigen.Thread{}, err
	}
	items := []apigen.Thread{threadResponse(thread, comments, authors)}
	if err = s.fillThreadReactions(ctx, items, actorID); err != nil {
		return apigen.Thread{}, err
	}
	return items[0], nil
}

// boardReaders keeps the users in ids who can still read the board, in their original order.
func boardReaders(ctx context.Context, q *db.Queries, boardID uuid.UUID, ids []uuid.UUID) ([]uuid.UUID, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := q.FilterBoardUsers(ctx, db.FilterBoardUsersParams{UserIds: pgUUIDs(ids), BoardID: pgUUID(boardID)})
	if err != nil {
		return nil, err
	}
	allowed := uuidSet(rows)
	result := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if _, ok := allowed[id]; ok {
			result = append(result, id)
		}
	}
	return result, nil
}

func notifyUsers(ctx context.Context, tx pgx.Tx, kind string, boardID, threadID, commentID, actorID uuid.UUID, recipients []uuid.UUID) error {
	for _, userID := range recipients {
		if userID == actorID {
			continue
		}
		thread := threadID
		comment := commentID
		actor := actorID
		_, err := notification.Notify(ctx, tx, notification.Notice{
			UserID:    userID,
			Kind:      kind,
			BoardID:   boardID,
			ThreadID:  &thread,
			CommentID: &comment,
			ActorID:   &actor,
		})
		if err != nil {
			return err
		}
	}
	return nil
}

func validateBody(body string) error {
	length := utf8.RuneCountInString(body)
	if length == 0 {
		return validationError("body", "too_short")
	}
	if length > maxBodyLength {
		return validationError("body", "too_long")
	}
	return nil
}

func textValue(value *string) pgtype.Text {
	if value == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *value, Valid: true}
}

func boardEventsChannel(boardID uuid.UUID) string {
	return fmt.Sprintf("mirro:board:%s:events", boardID)
}
