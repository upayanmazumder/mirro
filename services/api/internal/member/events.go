package member

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/member/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
)

func boardEventsChannel(boardID pgtype.UUID) string {
	return fmt.Sprintf("mirro:board:%s:events", uuid.UUID(boardID.Bytes))
}

func publishMembershipChanged(ctx context.Context, tx pgx.Tx, boardID, userID pgtype.UUID, role *authz.Role) error {
	var caps *[]apigen.Capability
	if role != nil {
		values := authz.APICapabilities(*role)
		caps = &values
	}
	return events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.MembershipChangedEvent{
		Type:    apigen.MembershipChanged,
		BoardId: uuid.UUID(boardID.Bytes),
		UserId:  uuid.UUID(userID.Bytes),
		Caps:    caps,
	})
}

func publishWorkspaceMembership(ctx context.Context, tx pgx.Tx, q *db.Queries, workspaceID uuid.UUID, userID pgtype.UUID, role *authz.Role) error {
	boards, err := q.ListBoardsWithoutOverride(ctx, db.ListBoardsWithoutOverrideParams{WorkspaceID: pgUUID(workspaceID), UserID: userID})
	if err != nil {
		return err
	}
	for _, boardID := range boards {
		if err = publishMembershipChanged(ctx, tx, boardID, userID, role); err != nil {
			return err
		}
	}
	return nil
}
