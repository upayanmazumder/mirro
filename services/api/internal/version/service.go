package version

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
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/syncpb"
	"github.com/upayanmazumder/mirro/services/api/internal/version/db"
)

const defaultSort = "-created_at"

type Syncer interface {
	GetVersionObjects(ctx context.Context, boardID, versionID uuid.UUID) ([]*syncpb.BoardObject, error)
	SaveVersion(ctx context.Context, boardID uuid.UUID, name string, kind syncpb.VersionKind, createdBy *uuid.UUID) (uuid.UUID, error)
	RestoreVersion(ctx context.Context, boardID, versionID, actorID uuid.UUID) (uuid.UUID, error)
}

type Service struct {
	pool   *pgxpool.Pool
	codec  *pagination.Codec
	syncer Syncer
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec, syncer Syncer) *Service {
	return &Service{pool: pool, codec: codec, syncer: syncer}
}

func (s *Service) List(ctx context.Context, boardID uuid.UUID, params apigen.ListVersionsParams) (apigen.VersionList, error) {
	sort := defaultSort
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != defaultSort {
		return apigen.VersionList{}, validationError("sort", "invalid_enum")
	}
	kind := ""
	if params.Kind != nil {
		if !params.Kind.Valid() {
			return apigen.VersionList{}, validationError("kind", "invalid_enum")
		}
		kind = string(*params.Kind)
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.VersionList{}, err
	}
	limit := limitOrDefault(params.Limit)
	rows, err := db.New(s.pool).ListVersionsByCreatedDesc(ctx, db.ListVersionsByCreatedDescParams{
		BoardID:   pgUUID(boardID),
		Kind:      kind,
		CursorKey: cursorKey,
		CursorID:  cursorID,
		Limit:     limit + 1,
	})
	if err != nil {
		return apigen.VersionList{}, err
	}
	items, next, err := s.paginate(rows, limit, sort)
	if err != nil {
		return apigen.VersionList{}, err
	}
	return apigen.VersionList{Items: items, NextCursor: next}, nil
}

func (s *Service) Objects(ctx context.Context, boardID, versionID uuid.UUID) ([]*syncpb.BoardObject, error) {
	if s.syncer == nil {
		return nil, apperr.ServiceUnavailable()
	}
	return s.syncer.GetVersionObjects(ctx, boardID, versionID)
}

func (s *Service) Save(ctx context.Context, boardID, actorID uuid.UUID, name string) (apigen.Version, error) {
	if s.syncer == nil {
		return apigen.Version{}, apperr.ServiceUnavailable()
	}
	id, err := s.syncer.SaveVersion(ctx, boardID, name, syncpb.VersionKind_VERSION_KIND_MANUAL, &actorID)
	if err != nil {
		return apigen.Version{}, err
	}
	saved, err := s.get(ctx, boardID, id)
	if err != nil {
		return apigen.Version{}, err
	}
	err = s.publish(ctx, boardID, apigen.VersionCreatedEvent{
		Type:      apigen.VersionCreated,
		BoardId:   boardID,
		VersionId: id,
	})
	if err != nil {
		return apigen.Version{}, err
	}
	return saved, nil
}

func (s *Service) Restore(ctx context.Context, boardID, versionID, actorID uuid.UUID) (apigen.RestoreResult, error) {
	if s.syncer == nil {
		return apigen.RestoreResult{}, apperr.ServiceUnavailable()
	}
	preRestoreID, err := s.syncer.RestoreVersion(ctx, boardID, versionID, actorID)
	if err != nil {
		return apigen.RestoreResult{}, err
	}
	err = s.publish(ctx, boardID,
		apigen.BoardRestoredEvent{
			Type:      apigen.BoardRestored,
			BoardId:   boardID,
			VersionId: versionID,
		},
		apigen.VersionCreatedEvent{
			Type:      apigen.VersionCreated,
			BoardId:   boardID,
			VersionId: preRestoreID,
		},
	)
	if err != nil {
		return apigen.RestoreResult{}, err
	}
	return apigen.RestoreResult{PreRestoreVersionId: preRestoreID}, nil
}

func (s *Service) get(ctx context.Context, boardID, versionID uuid.UUID) (apigen.Version, error) {
	row, err := db.New(s.pool).GetVersion(ctx, db.GetVersionParams{ID: pgUUID(versionID), BoardID: pgUUID(boardID)})
	if errors.Is(err, pgx.ErrNoRows) {
		return apigen.Version{}, apperr.VersionNotFound()
	}
	if err != nil {
		return apigen.Version{}, err
	}
	return versionResponse(row.ID, row.BoardID, row.Name, row.Kind, row.ObjectCount, row.CreatedBy, row.CreatedAt), nil
}

func (s *Service) publish(ctx context.Context, boardID uuid.UUID, entries ...any) error {
	target := fmt.Sprintf("mirro:board:%s:events", boardID)
	return postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		for _, entry := range entries {
			if err := events.Publish(ctx, tx, target, entry); err != nil {
				return err
			}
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

func (s *Service) paginate(rows []db.ListVersionsByCreatedDescRow, limit int32, sort string) ([]apigen.Version, *string, error) {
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
	items := make([]apigen.Version, len(rows))
	for i, row := range rows {
		items[i] = versionResponse(row.ID, row.BoardID, row.Name, row.Kind, row.ObjectCount, row.CreatedBy, row.CreatedAt)
	}
	return items, next, nil
}

func versionResponse(id, boardID pgtype.UUID, name, kind string, objectCount int32, createdBy pgtype.UUID, createdAt pgtype.Timestamptz) apigen.Version {
	response := apigen.Version{
		Id:          uuid.UUID(id.Bytes),
		BoardId:     uuid.UUID(boardID.Bytes),
		Name:        &name,
		Kind:        apigen.VersionKind(kind),
		ObjectCount: int(objectCount),
		CreatedAt:   createdAt.Time,
	}
	if createdBy.Valid {
		actor := uuid.UUID(createdBy.Bytes)
		response.CreatedBy = &actor
	}
	return response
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
