package comment

import (
	"context"
	"errors"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/comment/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

func (h *Handler) AddCommentReaction(ctx context.Context, request apigen.AddCommentReactionRequestObject) (apigen.AddCommentReactionResponseObject, error) {
	if err := h.setReaction(ctx, request.CommentId, request.Reaction, true); err != nil {
		return nil, err
	}
	return apigen.AddCommentReaction204Response{}, nil
}

func (h *Handler) RemoveCommentReaction(ctx context.Context, request apigen.RemoveCommentReactionRequestObject) (apigen.RemoveCommentReactionResponseObject, error) {
	if err := h.setReaction(ctx, request.CommentId, request.Reaction, false); err != nil {
		return nil, err
	}
	return apigen.RemoveCommentReaction204Response{}, nil
}

func (h *Handler) setReaction(ctx context.Context, commentID uuid.UUID, reaction apigen.Reaction, add bool) error {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return err
	}
	boardID, err := h.service.BoardOfComment(ctx, commentID)
	if err != nil {
		return err
	}
	if _, err = h.authz.Authorize(ctx, identity.UserID, boardID, authz.CommentWrite); err != nil {
		return err
	}
	return h.service.SetReaction(ctx, commentID, boardID, identity.UserID, reaction, add)
}

func (s *Service) SetReaction(ctx context.Context, commentID, boardID, userID uuid.UUID, reaction apigen.Reaction, add bool) error {
	if !slices.Contains([]apigen.Reaction{"thumbs_up", "heart", "tada", "smile", "thinking", "eyes"}, reaction) {
		return validationError("reaction", "invalid_enum")
	}
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		row, err := q.GetCommentForWrite(ctx, pgUUID(commentID))
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.CommentNotFound()
		}
		if err != nil {
			return err
		}
		if row.DeletedAt.Valid || uuid.UUID(row.BoardID.Bytes) != boardID {
			return apperr.CommentNotFound()
		}
		if add {
			err = q.AddReaction(ctx, db.AddReactionParams{CommentID: pgUUID(commentID), UserID: pgUUID(userID), Reaction: string(reaction)})
		} else {
			err = q.RemoveReaction(ctx, db.RemoveReactionParams{CommentID: pgUUID(commentID), UserID: pgUUID(userID), Reaction: string(reaction)})
		}
		if err != nil {
			return err
		}
		return events.Publish(ctx, tx, events.BoardChannel(boardID), apigen.CommentUpdatedEvent{Type: apigen.CommentUpdated, BoardId: boardID, ThreadId: uuid.UUID(row.ThreadID.Bytes), CommentId: commentID})
	})
}

func (s *Service) fillThreadReactions(ctx context.Context, threads []apigen.Thread, viewerID uuid.UUID) error {
	var comments []*apigen.Comment
	for i := range threads {
		items := threads[i].Comments
		for j := range items {
			comments = append(comments, &items[j])
		}
	}
	return s.fillReactions(ctx, comments, viewerID)
}

func (s *Service) fillReactions(ctx context.Context, comments []*apigen.Comment, viewerID uuid.UUID) error {
	if len(comments) == 0 {
		return nil
	}
	ids := make([]pgtype.UUID, len(comments))
	for i, comment := range comments {
		ids[i] = pgUUID(comment.Id)
	}
	rows, err := db.New(s.pool).ListReactions(ctx, db.ListReactionsParams{CommentIds: ids, UserID: pgUUID(viewerID)})
	if err != nil {
		return err
	}
	grouped := make(map[uuid.UUID][]apigen.CommentReaction)
	for _, row := range rows {
		id := uuid.UUID(row.CommentID.Bytes)
		grouped[id] = append(grouped[id], apigen.CommentReaction{Reaction: apigen.Reaction(row.Reaction), Count: int(row.Count), Mine: row.Mine})
	}
	for i := range comments {
		if reactions := grouped[comments[i].Id]; reactions != nil {
			comments[i].Reactions = reactions
		}
	}
	return nil
}
