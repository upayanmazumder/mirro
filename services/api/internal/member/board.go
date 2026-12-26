package member

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/member/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

// ListBoardMembers lists members. Without emails, the result hides emails and search ignores them.
func (s *Service) ListBoardMembers(ctx context.Context, boardID uuid.UUID, params apigen.ListBoardMembersParams, emails bool) (apigen.BoardMemberList, error) {
	sort := "name"
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != "name" && sort != "-created_at" {
		return apigen.BoardMemberList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.BoardMemberList{}, err
	}
	limit := limitOrDefault(params.Limit)
	q := db.New(s.pool)
	var rows []memberRow
	if sort == "name" {
		rows, err = listBoardMembersByName(ctx, q, boardID, roleFilter(params.Role), queryFilter(params.Q), emails, cursorKey, cursorID, limit+1)
	} else {
		rows, err = listBoardMembersNewest(ctx, q, boardID, roleFilter(params.Role), queryFilter(params.Q), emails, cursorKey, cursorID, limit+1)
	}
	if err != nil {
		return apigen.BoardMemberList{}, err
	}
	items, next, err := s.paginateMembers(rows, limit, sort, emails)
	if err != nil {
		return apigen.BoardMemberList{}, err
	}
	return apigen.BoardMemberList{Items: items, NextCursor: next}, nil
}

func listBoardMembersByName(ctx context.Context, q *db.Queries, boardID uuid.UUID, role, search string, emailSearch bool, cursorKey string, cursorID pgtype.UUID, limit int32) ([]memberRow, error) {
	rows, err := q.ListBoardMembersByName(ctx, db.ListBoardMembersByNameParams{
		BoardID:     pgUUID(boardID),
		Role:        role,
		Q:           search,
		EmailSearch: emailSearch,
		CursorKey:   cursorKey,
		CursorID:    cursorID,
		Limit:       limit,
	})
	if err != nil {
		return nil, err
	}
	result := make([]memberRow, len(rows))
	for i, row := range rows {
		result[i] = memberRow{ID: row.ID, Email: row.Email, Name: row.Name, AvatarUrl: row.AvatarUrl, Role: row.Role, CreatedAt: row.CreatedAt}
	}
	return result, nil
}

func listBoardMembersNewest(ctx context.Context, q *db.Queries, boardID uuid.UUID, role, search string, emailSearch bool, cursorKey string, cursorID pgtype.UUID, limit int32) ([]memberRow, error) {
	rows, err := q.ListBoardMembersNewest(ctx, db.ListBoardMembersNewestParams{
		BoardID:     pgUUID(boardID),
		Role:        role,
		Q:           search,
		EmailSearch: emailSearch,
		CursorKey:   cursorKey,
		CursorID:    cursorID,
		Limit:       limit,
	})
	if err != nil {
		return nil, err
	}
	result := make([]memberRow, len(rows))
	for i, row := range rows {
		result[i] = memberRow{ID: row.ID, Email: row.Email, Name: row.Name, AvatarUrl: row.AvatarUrl, Role: row.Role, CreatedAt: row.CreatedAt}
	}
	return result, nil
}

func (s *Service) SetBoardMember(ctx context.Context, boardID, userID uuid.UUID, rawRole apigen.Role, emails bool) (apigen.Member, error) {
	role, err := parseRole(rawRole)
	if err != nil {
		return apigen.Member{}, err
	}
	var result apigen.Member
	err = postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, err := q.GetUserByID(ctx, pgUUID(userID))
		if isNoRows(err) {
			return apperr.UserNotFound()
		}
		if err != nil {
			return err
		}
		inherited, err := q.GetInheritedBoardRole(ctx, db.GetInheritedBoardRoleParams{UserID: user.ID, BoardID: pgUUID(boardID)})
		if err != nil && !isNoRows(err) {
			return err
		}
		// Board roles override workspace roles, so a lower board role would lock a workspace owner out.
		if err == nil && authz.Role(inherited) == authz.RoleOwner && role != authz.RoleOwner {
			return apperr.Forbidden()
		}
		if err = q.UpsertBoardMember(ctx, db.UpsertBoardMemberParams{BoardID: pgUUID(boardID), UserID: user.ID, Role: string(role)}); err != nil {
			return err
		}
		if err = PublishMembershipChanged(ctx, tx, pgUUID(boardID), user.ID, &role); err != nil {
			return err
		}
		result = apigen.Member{User: memberUser(user, emails), Role: rawRole}
		return nil
	})
	return result, err
}

func (s *Service) RemoveBoardMember(ctx context.Context, boardID, userID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		deleted, err := q.DeleteBoardMember(ctx, db.DeleteBoardMemberParams{BoardID: pgUUID(boardID), UserID: pgUUID(userID)})
		if err != nil {
			return err
		}
		if deleted == 0 {
			return apperr.MemberNotFound()
		}
		inherited, err := q.GetInheritedBoardRole(ctx, db.GetInheritedBoardRoleParams{UserID: pgUUID(userID), BoardID: pgUUID(boardID)})
		var role *authz.Role
		if err == nil {
			value := authz.Role(inherited)
			role = &value
		} else if !isNoRows(err) {
			return err
		}
		return PublishMembershipChanged(ctx, tx, pgUUID(boardID), pgUUID(userID), role)
	})
}

// CanSeeBoardMemberEmails reports whether userID runs the board's workspace as an owner or editor.
// Board-only guests and workspace viewers see members without emails.
func (s *Service) CanSeeBoardMemberEmails(ctx context.Context, boardID, userID uuid.UUID) (bool, error) {
	return db.New(s.pool).CanSeeBoardMemberEmails(ctx, db.CanSeeBoardMemberEmailsParams{BoardID: pgUUID(boardID), UserID: pgUUID(userID)})
}
