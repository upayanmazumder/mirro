package workspace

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
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace/db"
)

type Service struct {
	pool  *pgxpool.Pool
	codec *pagination.Codec
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec) *Service {
	return &Service{pool: pool, codec: codec}
}

func (s *Service) List(ctx context.Context, userID uuid.UUID, params apigen.ListWorkspacesParams) (apigen.WorkspaceList, error) {
	sort := "name"
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != "name" && sort != "-created_at" {
		return apigen.WorkspaceList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.WorkspaceList{}, err
	}
	limit := limitOrDefault(params.Limit)
	q := db.New(s.pool)
	rows, err := listRows(ctx, q, userID, sort, cursorKey, cursorID, limit+1)
	if err != nil {
		return apigen.WorkspaceList{}, err
	}
	items, next, err := s.paginate(rows, limit, sort)
	if err != nil {
		return apigen.WorkspaceList{}, err
	}
	return apigen.WorkspaceList{Items: items, NextCursor: next}, nil
}

type workspaceRow struct {
	ID        pgtype.UUID
	Name      string
	CreatedBy pgtype.UUID
	CreatedAt pgtype.Timestamptz
	Icon      pgtype.Text
	Color     string
	Role      string
}

func listRows(ctx context.Context, q *db.Queries, userID uuid.UUID, sort, cursorKey string, cursorID pgtype.UUID, limit int32) ([]workspaceRow, error) {
	if sort == "name" {
		rows, err := q.ListWorkspacesByName(ctx, db.ListWorkspacesByNameParams{UserID: pgUUID(userID), CursorKey: cursorKey, CursorID: cursorID, Limit: limit})
		if err != nil {
			return nil, err
		}
		result := make([]workspaceRow, len(rows))
		for i, row := range rows {
			result[i] = workspaceRow{ID: row.ID, Name: row.Name, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, Icon: row.Icon, Color: row.Color, Role: row.Role}
		}
		return result, nil
	}
	rows, err := q.ListWorkspacesNewest(ctx, db.ListWorkspacesNewestParams{UserID: pgUUID(userID), CursorKey: cursorKey, CursorID: cursorID, Limit: limit})
	if err != nil {
		return nil, err
	}
	result := make([]workspaceRow, len(rows))
	for i, row := range rows {
		result[i] = workspaceRow{ID: row.ID, Name: row.Name, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, Icon: row.Icon, Color: row.Color, Role: row.Role}
	}
	return result, nil
}

func (s *Service) Create(ctx context.Context, userID uuid.UUID, name string) (apigen.Workspace, error) {
	var created db.Workspace
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		workspace, err := q.CreateWorkspace(ctx, db.CreateWorkspaceParams{Name: name, CreatedBy: pgUUID(userID)})
		if err != nil {
			return err
		}
		if err = q.UpsertWorkspaceMember(ctx, db.UpsertWorkspaceMemberParams{WorkspaceID: workspace.ID, UserID: pgUUID(userID), Role: string(authz.RoleOwner)}); err != nil {
			return err
		}
		created = workspace
		return nil
	})
	if err != nil {
		return apigen.Workspace{}, err
	}
	return workspaceResponse(created.ID, created.Name, created.CreatedBy, created.CreatedAt, created.Icon, created.Color, authz.RoleOwner), nil
}

func (s *Service) Get(ctx context.Context, workspaceID uuid.UUID, role authz.Role) (apigen.Workspace, error) {
	workspace, err := db.New(s.pool).GetWorkspace(ctx, pgUUID(workspaceID))
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.Workspace{}, apperr.WorkspaceNotFound()
	}
	if err != nil {
		return apigen.Workspace{}, err
	}
	return workspaceResponse(workspace.ID, workspace.Name, workspace.CreatedBy, workspace.CreatedAt, workspace.Icon, workspace.Color, role), nil
}

func (s *Service) Update(ctx context.Context, workspaceID uuid.UUID, input apigen.WorkspacePatch, role authz.Role) (apigen.Workspace, error) {
	params, err := workspacePatch(input)
	if err != nil {
		return apigen.Workspace{}, err
	}
	params.ID = pgUUID(workspaceID)
	workspace, err := db.New(s.pool).UpdateWorkspace(ctx, params)
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.Workspace{}, apperr.WorkspaceNotFound()
	}
	if err != nil {
		return apigen.Workspace{}, err
	}
	return workspaceResponse(workspace.ID, workspace.Name, workspace.CreatedBy, workspace.CreatedAt, workspace.Icon, workspace.Color, role), nil
}

// Delete removes the workspace and, through ON DELETE CASCADE, everything under it.
// Open boards learn about it from the board.deleted events, which the outbox relays after the commit.
func (s *Service) Delete(ctx context.Context, workspaceID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		boardIDs, err := q.ListLiveWorkspaceBoardIDs(ctx, pgUUID(workspaceID))
		if err != nil {
			return err
		}
		for _, id := range boardIDs {
			boardID := uuid.UUID(id.Bytes)
			if err = events.Publish(ctx, tx, events.BoardChannel(boardID), apigen.BoardDeletedEvent{Type: apigen.BoardDeleted, BoardId: boardID}); err != nil {
				return err
			}
		}
		deleted, err := q.DeleteWorkspace(ctx, pgUUID(workspaceID))
		if err != nil {
			return err
		}
		if deleted == 0 {
			return apperr.WorkspaceNotFound()
		}
		return nil
	})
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

func (s *Service) paginate(rows []workspaceRow, limit int32, sort string) ([]apigen.Workspace, *string, error) {
	var next *string
	if len(rows) > int(limit) {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		key := last.Name
		if sort == "-created_at" {
			key = last.CreatedAt.Time.UTC().Format(time.RFC3339Nano)
		}
		encoded, err := s.codec.Encode(pagination.Cursor{Sort: sort, Key: key, ID: uuid.UUID(last.ID.Bytes)})
		if err != nil {
			return nil, nil, err
		}
		next = &encoded
	}
	items := make([]apigen.Workspace, len(rows))
	for i, row := range rows {
		items[i] = workspaceResponse(row.ID, row.Name, row.CreatedBy, row.CreatedAt, row.Icon, row.Color, authz.Role(row.Role))
	}
	return items, next, nil
}

func workspaceResponse(id pgtype.UUID, name string, createdBy pgtype.UUID, createdAt pgtype.Timestamptz, icon pgtype.Text, color string, role authz.Role) apigen.Workspace {
	var iconValue *string
	if icon.Valid {
		iconValue = &icon.String
	}
	return apigen.Workspace{
		Icon:         iconValue,
		Color:        apigen.WorkspaceColor(color),
		Id:           uuid.UUID(id.Bytes),
		Name:         name,
		CreatedBy:    uuid.UUID(createdBy.Bytes),
		CreatedAt:    createdAt.Time,
		Role:         apigen.Role(role),
		Capabilities: authz.APICapabilities(role),
	}
}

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

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }
