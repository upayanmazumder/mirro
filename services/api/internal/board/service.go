package board

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
)

const templateOrigin = "template"

type MutationApplier interface {
	ApplyMutations(ctx context.Context, boardID, actorID uuid.UUID, origin string, mutations []*syncpb.Mutation) ([]string, string, error)
}

type Service struct {
	pool    *pgxpool.Pool
	codec   *pagination.Codec
	applier MutationApplier
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec, applier MutationApplier) *Service {
	return &Service{pool: pool, codec: codec, applier: applier}
}

func (s *Service) Create(ctx context.Context, workspaceID, actorID uuid.UUID, input apigen.CreateBoardInput) (apigen.Board, error) {
	var mutations []*syncpb.Mutation
	if input.Template != nil {
		if s.applier == nil {
			return apigen.Board{}, apperr.ServiceUnavailable()
		}
		var err error
		mutations, err = templateMutations(string(*input.Template))
		if err != nil {
			return apigen.Board{}, err
		}
	}
	var created db.Board
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		board, err := q.CreateBoard(ctx, db.CreateBoardParams{WorkspaceID: pgUUID(workspaceID), Name: input.Name, Template: templateValue(input.Template), CreatedBy: pgUUID(actorID)})
		if err != nil {
			return err
		}
		if err = q.AddBoardOwner(ctx, db.AddBoardOwnerParams{BoardID: board.ID, UserID: pgUUID(actorID)}); err != nil {
			return err
		}
		created = board
		return nil
	})
	if err != nil {
		return apigen.Board{}, err
	}
	if len(mutations) > 0 {
		if _, _, err = s.applier.ApplyMutations(ctx, uuid.UUID(created.ID.Bytes), actorID, templateOrigin, mutations); err != nil {
			_ = db.New(s.pool).HardDeleteBoard(ctx, created.ID)
			return apigen.Board{}, err
		}
	}
	return boardResponse(created, authz.RoleOwner), nil
}

func templateValue(template *apigen.CreateBoardInputTemplate) pgtype.Text {
	if template == nil {
		return pgtype.Text{}
	}
	return pgtype.Text{String: string(*template), Valid: true}
}

func (s *Service) Get(ctx context.Context, boardID uuid.UUID, role authz.Role) (apigen.Board, error) {
	board, err := db.New(s.pool).GetBoard(ctx, pgUUID(boardID))
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.Board{}, apperr.BoardNotFound()
	}
	if err != nil {
		return apigen.Board{}, err
	}
	response := boardResponse(board.Board, role)
	response.PreviewUpdatedAt = previewTime(board.PreviewUpdatedAt)
	return response, nil
}

func (s *Service) Update(ctx context.Context, boardID uuid.UUID, name string, role authz.Role) (apigen.Board, error) {
	board, err := db.New(s.pool).UpdateBoardName(ctx, db.UpdateBoardNameParams{ID: pgUUID(boardID), Name: name})
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.Board{}, apperr.BoardNotFound()
	}
	if err != nil {
		return apigen.Board{}, err
	}
	return s.Get(ctx, uuid.UUID(board.ID.Bytes), role)
}

func (s *Service) Delete(ctx context.Context, boardID uuid.UUID) error {
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		deleted, err := db.New(tx).SoftDeleteBoard(ctx, pgUUID(boardID))
		if err != nil {
			return err
		}
		if deleted == 0 {
			return apperr.BoardNotFound()
		}
		return events.Publish(ctx, tx, boardEventsChannel(boardID), apigen.BoardDeletedEvent{Type: apigen.BoardDeleted, BoardId: boardID})
	})
}

func boardEventsChannel(boardID uuid.UUID) string {
	return fmt.Sprintf("mirro:board:%s:events", boardID)
}

func (s *Service) List(ctx context.Context, workspaceID, userID uuid.UUID, params apigen.ListBoardsParams) (apigen.BoardList, error) {
	sort := "-updated_at"
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != "-updated_at" && sort != "name" && sort != "-created_at" {
		return apigen.BoardList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.BoardList{}, err
	}
	limit := limitOrDefault(params.Limit)
	rows, err := listRows(ctx, db.New(s.pool), workspaceID, userID, sort, boardFilters(params), cursorKey, cursorID, limit+1)
	if err != nil {
		return apigen.BoardList{}, err
	}
	items, next, err := s.paginate(rows, limit, sort)
	if err != nil {
		return apigen.BoardList{}, err
	}
	return apigen.BoardList{Items: items, NextCursor: next}, nil
}

type boardRow struct {
	ID               pgtype.UUID
	WorkspaceID      pgtype.UUID
	Name             string
	Template         pgtype.Text
	CreatedBy        pgtype.UUID
	CreatedAt        pgtype.Timestamptz
	UpdatedAt        pgtype.Timestamptz
	Role             string
	PreviewUpdatedAt pgtype.Timestamptz
}

type boardFilterValues struct {
	q, template string
}

func boardFilters(params apigen.ListBoardsParams) boardFilterValues {
	var filters boardFilterValues
	if params.Q != nil {
		filters.q = *params.Q
	}
	if params.Template != nil {
		filters.template = string(*params.Template)
	}
	return filters
}

func listRows(ctx context.Context, q *db.Queries, workspaceID, userID uuid.UUID, sort string, filters boardFilterValues, cursorKey string, cursorID pgtype.UUID, limit int32) ([]boardRow, error) {
	switch sort {
	case "-updated_at":
		rows, err := q.ListBoardsByUpdatedDesc(ctx, db.ListBoardsByUpdatedDescParams{UserID: pgUUID(userID), WorkspaceID: pgUUID(workspaceID), Q: filters.q, Template: filters.template, CursorKey: cursorKey, CursorID: cursorID, Limit: limit})
		if err != nil {
			return nil, err
		}
		result := make([]boardRow, len(rows))
		for i, row := range rows {
			result[i] = boardRow{ID: row.ID, WorkspaceID: row.WorkspaceID, Name: row.Name, Template: row.Template, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, Role: row.Role, PreviewUpdatedAt: row.PreviewUpdatedAt}
		}
		return result, nil
	case "name":
		rows, err := q.ListBoardsByName(ctx, db.ListBoardsByNameParams{UserID: pgUUID(userID), WorkspaceID: pgUUID(workspaceID), Q: filters.q, Template: filters.template, CursorKey: cursorKey, CursorID: cursorID, Limit: limit})
		if err != nil {
			return nil, err
		}
		result := make([]boardRow, len(rows))
		for i, row := range rows {
			result[i] = boardRow{ID: row.ID, WorkspaceID: row.WorkspaceID, Name: row.Name, Template: row.Template, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, Role: row.Role, PreviewUpdatedAt: row.PreviewUpdatedAt}
		}
		return result, nil
	default:
		rows, err := q.ListBoardsByCreatedDesc(ctx, db.ListBoardsByCreatedDescParams{UserID: pgUUID(userID), WorkspaceID: pgUUID(workspaceID), Q: filters.q, Template: filters.template, CursorKey: cursorKey, CursorID: cursorID, Limit: limit})
		if err != nil {
			return nil, err
		}
		result := make([]boardRow, len(rows))
		for i, row := range rows {
			result[i] = boardRow{ID: row.ID, WorkspaceID: row.WorkspaceID, Name: row.Name, Template: row.Template, CreatedBy: row.CreatedBy, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, Role: row.Role, PreviewUpdatedAt: row.PreviewUpdatedAt}
		}
		return result, nil
	}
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

func (s *Service) paginate(rows []boardRow, limit int32, sort string) ([]apigen.Board, *string, error) {
	var next *string
	if len(rows) > int(limit) {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		encoded, err := s.codec.Encode(pagination.Cursor{Sort: sort, Key: cursorKey(last, sort), ID: uuid.UUID(last.ID.Bytes)})
		if err != nil {
			return nil, nil, err
		}
		next = &encoded
	}
	items := make([]apigen.Board, len(rows))
	for i, row := range rows {
		items[i] = boardResponseFromRow(row)
	}
	return items, next, nil
}

func cursorKey(row boardRow, sort string) string {
	switch sort {
	case "name":
		return row.Name
	case "-created_at":
		return row.CreatedAt.Time.UTC().Format(time.RFC3339Nano)
	default:
		return row.UpdatedAt.Time.UTC().Format(time.RFC3339Nano)
	}
}

func boardResponse(board db.Board, role authz.Role) apigen.Board {
	return apigen.Board{
		Id:           uuid.UUID(board.ID.Bytes),
		WorkspaceId:  uuid.UUID(board.WorkspaceID.Bytes),
		Name:         board.Name,
		Template:     boardTemplate(board.Template),
		CreatedBy:    uuid.UUID(board.CreatedBy.Bytes),
		CreatedAt:    board.CreatedAt.Time,
		UpdatedAt:    board.UpdatedAt.Time,
		Role:         apigen.Role(role),
		Capabilities: authz.APICapabilities(role),
	}
}

func boardResponseFromRow(row boardRow) apigen.Board {
	return apigen.Board{
		PreviewUpdatedAt: previewTime(row.PreviewUpdatedAt),
		Id:               uuid.UUID(row.ID.Bytes),
		WorkspaceId:      uuid.UUID(row.WorkspaceID.Bytes),
		Name:             row.Name,
		Template:         boardTemplate(row.Template),
		CreatedBy:        uuid.UUID(row.CreatedBy.Bytes),
		CreatedAt:        row.CreatedAt.Time,
		UpdatedAt:        row.UpdatedAt.Time,
		Role:             apigen.Role(row.Role),
		Capabilities:     authz.APICapabilities(authz.Role(row.Role)),
	}
}

func boardTemplate(value pgtype.Text) *apigen.BoardTemplate {
	if !value.Valid {
		return nil
	}
	template := apigen.BoardTemplate(value.String)
	return &template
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
