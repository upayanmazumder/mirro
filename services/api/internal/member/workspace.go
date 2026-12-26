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

// ListWorkspaceMembers lists members. Without emails, the result hides emails and search ignores them.
func (s *Service) ListWorkspaceMembers(ctx context.Context, workspaceID uuid.UUID, params apigen.ListWorkspaceMembersParams, emails bool) (apigen.WorkspaceMemberList, error) {
	sort := "name"
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != "name" && sort != "-created_at" {
		return apigen.WorkspaceMemberList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.WorkspaceMemberList{}, err
	}
	limit := limitOrDefault(params.Limit)
	q := db.New(s.pool)
	var rows []memberRow
	if sort == "name" {
		rows, err = listWorkspaceMembersByName(ctx, q, workspaceID, roleFilter(params.Role), queryFilter(params.Q), emails, cursorKey, cursorID, limit+1)
	} else {
		rows, err = listWorkspaceMembersNewest(ctx, q, workspaceID, roleFilter(params.Role), queryFilter(params.Q), emails, cursorKey, cursorID, limit+1)
	}
	if err != nil {
		return apigen.WorkspaceMemberList{}, err
	}
	items, next, err := s.paginateMembers(rows, limit, sort, emails)
	if err != nil {
		return apigen.WorkspaceMemberList{}, err
	}
	return apigen.WorkspaceMemberList{Items: items, NextCursor: next}, nil
}

func listWorkspaceMembersByName(ctx context.Context, q *db.Queries, workspaceID uuid.UUID, role, search string, emailSearch bool, cursorKey string, cursorID pgtype.UUID, limit int32) ([]memberRow, error) {
	rows, err := q.ListWorkspaceMembersByName(ctx, db.ListWorkspaceMembersByNameParams{
		WorkspaceID: pgUUID(workspaceID),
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
	return workspaceMemberRows(rows), nil
}

func listWorkspaceMembersNewest(ctx context.Context, q *db.Queries, workspaceID uuid.UUID, role, search string, emailSearch bool, cursorKey string, cursorID pgtype.UUID, limit int32) ([]memberRow, error) {
	rows, err := q.ListWorkspaceMembersNewest(ctx, db.ListWorkspaceMembersNewestParams{
		WorkspaceID: pgUUID(workspaceID),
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

func workspaceMemberRows(rows []db.ListWorkspaceMembersByNameRow) []memberRow {
	result := make([]memberRow, len(rows))
	for i, row := range rows {
		result[i] = memberRow{ID: row.ID, Email: row.Email, Name: row.Name, AvatarUrl: row.AvatarUrl, Role: row.Role, CreatedAt: row.CreatedAt}
	}
	return result
}

func (s *Service) AddWorkspaceMember(ctx context.Context, workspaceID uuid.UUID, input apigen.MemberInput) (apigen.Member, error) {
	role, err := parseRole(input.Role)
	if err != nil {
		return apigen.Member{}, err
	}
	var result apigen.Member
	err = postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		user, err := q.GetUserByEmail(ctx, string(input.Email))
		if isNoRows(err) {
			return apperr.UserNotFound()
		}
		if err != nil {
			return err
		}
		added, err := q.AddWorkspaceMember(ctx, db.AddWorkspaceMemberParams{WorkspaceID: pgUUID(workspaceID), UserID: user.ID, Role: string(role)})
		if err != nil {
			return err
		}
		if added == 0 {
			return apperr.MemberExists()
		}
		if err = applyWorkspaceMembership(ctx, tx, q, workspaceID, user.ID, &role); err != nil {
			return err
		}
		result = apigen.Member{User: memberUser(user, true), Role: input.Role}
		return nil
	})
	return result, err
}

func (s *Service) SetWorkspaceMember(ctx context.Context, workspaceID, userID uuid.UUID, rawRole apigen.Role) (apigen.Member, error) {
	role, err := parseRole(rawRole)
	if err != nil {
		return apigen.Member{}, err
	}
	var result apigen.Member
	err = postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		owners, err := q.LockWorkspaceOwners(ctx, pgUUID(workspaceID))
		if err != nil {
			return err
		}
		current, err := q.GetWorkspaceMemberRole(ctx, db.GetWorkspaceMemberRoleParams{WorkspaceID: pgUUID(workspaceID), UserID: pgUUID(userID)})
		if isNoRows(err) {
			return apperr.MemberNotFound()
		}
		if err != nil {
			return err
		}
		if authz.Role(current) == authz.RoleOwner && role != authz.RoleOwner && len(owners) <= 1 {
			return apperr.LastOwner()
		}
		updated, err := q.UpdateWorkspaceMemberRole(ctx, db.UpdateWorkspaceMemberRoleParams{WorkspaceID: pgUUID(workspaceID), UserID: pgUUID(userID), Role: string(role)})
		if err != nil {
			return err
		}
		if updated == 0 {
			return apperr.MemberNotFound()
		}
		user, err := q.GetUserByID(ctx, pgUUID(userID))
		if err != nil {
			return err
		}
		if err = applyWorkspaceMembership(ctx, tx, q, workspaceID, user.ID, &role); err != nil {
			return err
		}
		result = apigen.Member{User: memberUser(user, true), Role: rawRole}
		return nil
	})
	return result, err
}

func (s *Service) RemoveWorkspaceMember(ctx context.Context, workspaceID, userID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		owners, err := q.LockWorkspaceOwners(ctx, pgUUID(workspaceID))
		if err != nil {
			return err
		}
		current, err := q.GetWorkspaceMemberRole(ctx, db.GetWorkspaceMemberRoleParams{WorkspaceID: pgUUID(workspaceID), UserID: pgUUID(userID)})
		if isNoRows(err) {
			return apperr.MemberNotFound()
		}
		if err != nil {
			return err
		}
		if authz.Role(current) == authz.RoleOwner && len(owners) <= 1 {
			return apperr.LastOwner()
		}
		deleted, err := q.DeleteWorkspaceMember(ctx, db.DeleteWorkspaceMemberParams{WorkspaceID: pgUUID(workspaceID), UserID: pgUUID(userID)})
		if err != nil {
			return err
		}
		if deleted == 0 {
			return apperr.MemberNotFound()
		}
		return applyWorkspaceMembership(ctx, tx, q, workspaceID, pgUUID(userID), nil)
	})
}
