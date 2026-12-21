package sharelink

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/member"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/sharelink/db"
)

const defaultSort = "-created_at"

type Service struct {
	pool  *pgxpool.Pool
	codec *pagination.Codec
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec) *Service {
	return &Service{pool: pool, codec: codec}
}

func (s *Service) List(ctx context.Context, boardID uuid.UUID, params apigen.ListShareLinksParams) (apigen.ShareLinkList, error) {
	sort := defaultSort
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	if sort != defaultSort {
		return apigen.ShareLinkList{}, validationError("sort", "invalid_enum")
	}
	cursorKey, cursorID, err := s.decodeCursor(params.Cursor, sort)
	if err != nil {
		return apigen.ShareLinkList{}, err
	}
	limit := limitOrDefault(params.Limit)
	rows, err := db.New(s.pool).ListShareLinksByCreatedDesc(ctx, db.ListShareLinksByCreatedDescParams{
		BoardID:   pgUUID(boardID),
		CursorKey: cursorKey,
		CursorID:  cursorID,
		Limit:     limit + 1,
	})
	if err != nil {
		return apigen.ShareLinkList{}, err
	}
	items, next, err := s.paginate(rows, limit, sort)
	if err != nil {
		return apigen.ShareLinkList{}, err
	}
	return apigen.ShareLinkList{Items: items, NextCursor: next}, nil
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

func (s *Service) paginate(rows []db.ListShareLinksByCreatedDescRow, limit int32, sort string) ([]apigen.ShareLink, *string, error) {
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
	items := make([]apigen.ShareLink, len(rows))
	for i, row := range rows {
		items[i] = shareLinkFromListRow(row)
	}
	return items, next, nil
}

func (s *Service) Create(ctx context.Context, boardID, actorID uuid.UUID, input apigen.ShareLinkInput) (apigen.CreatedShareLink, error) {
	role, err := parseRole(input.Role)
	if err != nil {
		return apigen.CreatedShareLink{}, err
	}
	token, hash, err := newToken()
	if err != nil {
		return apigen.CreatedShareLink{}, err
	}
	created, err := db.New(s.pool).CreateShareLink(ctx, db.CreateShareLinkParams{
		BoardID:   pgUUID(boardID),
		TokenHash: hash,
		Role:      string(role),
		ExpiresAt: timeValue(input.ExpiresAt),
		CreatedBy: pgUUID(actorID),
	})
	if err != nil {
		return apigen.CreatedShareLink{}, err
	}
	return createdShareLinkResponse(created, token), nil
}

func (s *Service) Revoke(ctx context.Context, boardID, linkID uuid.UUID) error {
	revoked, err := db.New(s.pool).RevokeShareLink(ctx, db.RevokeShareLinkParams{ID: pgUUID(linkID), BoardID: pgUUID(boardID)})
	if err != nil {
		return err
	}
	if revoked == 0 {
		return apperr.LinkNotFound()
	}
	return nil
}

func (s *Service) Accept(ctx context.Context, userID uuid.UUID, token string) (apigen.Board, error) {
	sum := sha256.Sum256([]byte(token))
	var accepted apigen.Board
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		link, err := q.GetShareLinkByToken(ctx, sum[:])
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.LinkExpired()
		}
		if err != nil {
			return err
		}
		if link.RevokedAt.Valid || link.Expired {
			return apperr.LinkExpired()
		}
		user := pgUUID(userID)
		current, err := q.GetEffectiveBoardRole(ctx, db.GetEffectiveBoardRoleParams{BoardID: link.BoardID, UserID: user})
		if err != nil {
			return err
		}
		effective := authz.Role(current)
		granted := authz.Role(link.Role)
		if roleRank(granted) > roleRank(effective) {
			if err = q.UpsertBoardMember(ctx, db.UpsertBoardMemberParams{BoardID: link.BoardID, UserID: user, Role: string(granted)}); err != nil {
				return err
			}
			effective = granted
		}
		if err = member.PublishMembershipChanged(ctx, tx, link.BoardID, user, &effective); err != nil {
			return err
		}
		row, err := q.GetBoardForAccept(ctx, link.BoardID)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.LinkExpired()
		}
		if err != nil {
			return err
		}
		accepted = boardResponse(row, effective)
		return nil
	})
	if err != nil {
		return apigen.Board{}, err
	}
	return accepted, nil
}

func newToken() (string, []byte, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	sum := sha256.Sum256([]byte(token))
	return token, sum[:], nil
}

func parseRole(raw apigen.Role) (authz.Role, error) {
	role := authz.Role(raw)
	if !authz.ValidRole(role) {
		return "", validationError("role", "invalid_enum")
	}
	return role, nil
}

func roleRank(role authz.Role) int {
	switch role {
	case authz.RoleOwner:
		return 4
	case authz.RoleEditor:
		return 3
	case authz.RoleCommenter:
		return 2
	case authz.RoleViewer:
		return 1
	default:
		return 0
	}
}

func shareLinkFromListRow(row db.ListShareLinksByCreatedDescRow) apigen.ShareLink {
	return apigen.ShareLink{
		Id:        uuid.UUID(row.ID.Bytes),
		BoardId:   uuid.UUID(row.BoardID.Bytes),
		Role:      apigen.Role(row.Role),
		ExpiresAt: timePointer(row.ExpiresAt),
		RevokedAt: timePointer(row.RevokedAt),
		CreatedBy: uuid.UUID(row.CreatedBy.Bytes),
		CreatedAt: row.CreatedAt.Time,
	}
}

func createdShareLinkResponse(row db.ShareLink, token string) apigen.CreatedShareLink {
	return apigen.CreatedShareLink{
		Id:        uuid.UUID(row.ID.Bytes),
		BoardId:   uuid.UUID(row.BoardID.Bytes),
		Role:      apigen.Role(row.Role),
		ExpiresAt: timePointer(row.ExpiresAt),
		RevokedAt: timePointer(row.RevokedAt),
		CreatedBy: uuid.UUID(row.CreatedBy.Bytes),
		CreatedAt: row.CreatedAt.Time,
		Token:     token,
	}
}

func boardResponse(row db.Board, role authz.Role) apigen.Board {
	return apigen.Board{
		Id:           uuid.UUID(row.ID.Bytes),
		WorkspaceId:  uuid.UUID(row.WorkspaceID.Bytes),
		Name:         row.Name,
		Template:     boardTemplate(row.Template),
		CreatedBy:    uuid.UUID(row.CreatedBy.Bytes),
		CreatedAt:    row.CreatedAt.Time,
		UpdatedAt:    row.UpdatedAt.Time,
		Role:         apigen.Role(role),
		Capabilities: authz.APICapabilities(role),
	}
}

func boardTemplate(value pgtype.Text) *apigen.BoardTemplate {
	if !value.Valid {
		return nil
	}
	template := apigen.BoardTemplate(value.String)
	return &template
}

func timePointer(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	t := value.Time
	return &t
}

func timeValue(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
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
