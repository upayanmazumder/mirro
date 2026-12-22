package comment

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/comment/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
)

const defaultSort = "-created_at"

type Service struct {
	pool  *pgxpool.Pool
	codec *pagination.Codec
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec) *Service {
	return &Service{pool: pool, codec: codec}
}

func (s *Service) BoardOfThread(ctx context.Context, threadID uuid.UUID) (uuid.UUID, error) {
	row, err := db.New(s.pool).GetThreadBoard(ctx, pgUUID(threadID))
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.UUID{}, apperr.ThreadNotFound()
	}
	if err != nil {
		return uuid.UUID{}, err
	}
	return uuid.UUID(row.Bytes), nil
}

func (s *Service) BoardOfComment(ctx context.Context, commentID uuid.UUID) (uuid.UUID, error) {
	row, err := db.New(s.pool).GetCommentBoard(ctx, pgUUID(commentID))
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.UUID{}, apperr.CommentNotFound()
	}
	if err != nil {
		return uuid.UUID{}, err
	}
	return uuid.UUID(row.Bytes), nil
}

func (s *Service) ListThreads(ctx context.Context, boardID, viewerID uuid.UUID, params apigen.ListThreadsParams) (apigen.ThreadList, error) {
	sort := defaultSort
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != defaultSort {
		return apigen.ThreadList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.ThreadList{}, err
	}
	objectID := ""
	if params.ObjectId != nil {
		objectID = *params.ObjectId
	}
	var resolved pgtype.Bool
	if params.Resolved != nil {
		resolved = pgtype.Bool{Bool: *params.Resolved, Valid: true}
	}
	limit := limitOrDefault(params.Limit)
	rows, err := db.New(s.pool).ListThreadsByCreatedDesc(ctx, db.ListThreadsByCreatedDescParams{
		BoardID:   pgUUID(boardID),
		ObjectID:  objectID,
		Resolved:  resolved,
		CursorKey: cursorKey,
		CursorID:  cursorID,
		Limit:     limit + 1,
	})
	if err != nil {
		return apigen.ThreadList{}, err
	}
	items, next, err := s.paginateThreads(ctx, rows, viewerID, limit, sort)
	if err != nil {
		return apigen.ThreadList{}, err
	}
	return apigen.ThreadList{Items: items, NextCursor: next}, nil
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

func (s *Service) paginateThreads(ctx context.Context, rows []db.CommentThread, viewerID uuid.UUID, limit int32, sort string) ([]apigen.Thread, *string, error) {
	var next *string
	if len(rows) > int(limit) {
		rows = rows[:limit]
		last := rows[len(rows)-1]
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
	if len(rows) == 0 {
		return []apigen.Thread{}, next, nil
	}
	ids := make([]pgtype.UUID, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}
	comments, err := db.New(s.pool).ListCommentsByThreadIDs(ctx, ids)
	if err != nil {
		return nil, nil, err
	}
	authors, err := loadAuthors(ctx, db.New(s.pool), rows, comments)
	if err != nil {
		return nil, nil, err
	}
	grouped := make(map[uuid.UUID][]db.Comment, len(rows))
	for _, item := range comments {
		threadID := uuid.UUID(item.ThreadID.Bytes)
		grouped[threadID] = append(grouped[threadID], item)
	}
	items := make([]apigen.Thread, len(rows))
	for i, row := range rows {
		items[i] = threadResponse(row, grouped[uuid.UUID(row.ID.Bytes)], authors)
	}
	if err = s.fillThreadReactions(ctx, items, viewerID); err != nil {
		return nil, nil, err
	}
	return items, next, nil
}

func loadAuthors(ctx context.Context, q *db.Queries, threads []db.CommentThread, comments []db.Comment) (map[uuid.UUID]apigen.CommentAuthor, error) {
	ids := make([]pgtype.UUID, 0, len(threads)+len(comments))
	for _, thread := range threads {
		ids = append(ids, thread.CreatedBy)
	}
	for _, comment := range comments {
		ids = append(ids, comment.AuthorID)
	}
	rows, err := q.ListCommentAuthors(ctx, ids)
	if err != nil {
		return nil, err
	}
	authors := make(map[uuid.UUID]apigen.CommentAuthor, len(rows))
	for _, row := range rows {
		id := uuid.UUID(row.ID.Bytes)
		author := apigen.CommentAuthor{Id: id, Name: row.Name}
		if strings.HasPrefix(row.AvatarUrl.String, "https://") {
			author.AvatarUrl = textPointer(row.AvatarUrl)
		}
		authors[id] = author
	}
	return authors, nil
}

func threadResponse(row db.CommentThread, comments []db.Comment, authors map[uuid.UUID]apigen.CommentAuthor) apigen.Thread {
	items := make([]apigen.Comment, len(comments))
	for i, item := range comments {
		items[i] = commentResponse(item, authors)
	}
	return apigen.Thread{
		Id:         uuid.UUID(row.ID.Bytes),
		BoardId:    uuid.UUID(row.BoardID.Bytes),
		ObjectId:   textPointer(row.ObjectID),
		AnchorX:    float32(row.AnchorX),
		AnchorY:    float32(row.AnchorY),
		ResolvedAt: timePointer(row.ResolvedAt),
		CreatedBy:  uuid.UUID(row.CreatedBy.Bytes),
		Author:     authors[uuid.UUID(row.CreatedBy.Bytes)],
		CreatedAt:  row.CreatedAt.Time,
		Comments:   items,
	}
}

func commentResponse(row db.Comment, authors map[uuid.UUID]apigen.CommentAuthor) apigen.Comment {
	// Comments deleted before the delete cleared their text still hold it, so the response hides it.
	if row.DeletedAt.Valid {
		row.Body, row.Mentions = "", nil
	}
	mentions := make([]openapi_types.UUID, len(row.Mentions))
	for i, mention := range row.Mentions {
		mentions[i] = uuid.UUID(mention.Bytes)
	}
	return apigen.Comment{
		Reactions: []apigen.CommentReaction{},
		Id:        uuid.UUID(row.ID.Bytes),
		ThreadId:  uuid.UUID(row.ThreadID.Bytes),
		AuthorId:  uuid.UUID(row.AuthorID.Bytes),
		Author:    authors[uuid.UUID(row.AuthorID.Bytes)],
		Body:      row.Body,
		Mentions:  mentions,
		CreatedAt: row.CreatedAt.Time,
		EditedAt:  timePointer(row.EditedAt),
		DeletedAt: timePointer(row.DeletedAt),
	}
}

func textPointer(value pgtype.Text) *string {
	if !value.Valid {
		return nil
	}
	text := value.String
	return &text
}

func timePointer(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	t := value.Time
	return &t
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func pgUUIDs(ids []uuid.UUID) []pgtype.UUID {
	result := make([]pgtype.UUID, len(ids))
	for i, id := range ids {
		result[i] = pgUUID(id)
	}
	return result
}

func uuidSet(ids []pgtype.UUID) map[uuid.UUID]struct{} {
	set := make(map[uuid.UUID]struct{}, len(ids))
	for _, id := range ids {
		set[uuid.UUID(id.Bytes)] = struct{}{}
	}
	return set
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
