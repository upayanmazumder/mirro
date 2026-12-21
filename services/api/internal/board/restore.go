package board

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

func (h *Handler) RestoreBoard(ctx context.Context, request apigen.RestoreBoardRequestObject) (apigen.RestoreBoardResponseObject, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return nil, err
	}
	restored, err := h.service.Restore(ctx, request.BoardId, identity.UserID)
	if err != nil {
		return nil, err
	}
	return apigen.RestoreBoard200JSONResponse(restored), nil
}

func (s *Service) Restore(ctx context.Context, boardID, userID uuid.UUID) (apigen.Board, error) {
	var restored apigen.Board
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		row, err := q.GetDeletedBoard(ctx, db.GetDeletedBoardParams{BoardID: pgUUID(boardID), UserID: pgUUID(userID)})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.BoardNotFound()
		}
		if err != nil {
			return err
		}
		role := authz.Role(row.Role)
		if !authz.Allows(role, authz.BoardDelete) {
			return apperr.Forbidden()
		}
		if !row.DeletedAt.Valid {
			return apperr.BoardNotDeleted()
		}
		if err = q.RestoreBoard(ctx, pgUUID(boardID)); err != nil {
			return err
		}
		board, err := q.GetBoard(ctx, pgUUID(boardID))
		if err != nil {
			return err
		}
		restored = boardResponse(board.Board, role)
		restored.PreviewUpdatedAt = previewTime(board.PreviewUpdatedAt)
		return nil
	})
	return restored, err
}
