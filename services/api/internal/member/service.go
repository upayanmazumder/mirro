package member

import (
	"errors"
	"net/url"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/member/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
)

type Service struct {
	pool  *pgxpool.Pool
	codec *pagination.Codec
}

func NewService(pool *pgxpool.Pool, codec *pagination.Codec) *Service {
	return &Service{pool: pool, codec: codec}
}

type memberRow struct {
	ID        pgtype.UUID
	Email     string
	Name      string
	AvatarUrl pgtype.Text
	Role      string
	CreatedAt pgtype.Timestamptz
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

func (s *Service) encodeCursor(sort, key string, id pgtype.UUID) (*string, error) {
	encoded, err := s.codec.Encode(pagination.Cursor{Sort: sort, Key: key, ID: uuid.UUID(id.Bytes)})
	if err != nil {
		return nil, err
	}
	return &encoded, nil
}

func cursorKeyForSort(sort string, row memberRow) string {
	if sort == "-created_at" {
		return row.CreatedAt.Time.UTC().Format(time.RFC3339Nano)
	}
	return row.Name
}

func (s *Service) paginateMembers(rows []memberRow, limit int32, sort string, emails bool) ([]apigen.Member, *string, error) {
	var next *string
	if len(rows) > int(limit) {
		rows = rows[:limit]
		last := rows[len(rows)-1]
		encoded, err := s.encodeCursor(sort, cursorKeyForSort(sort, last), last.ID)
		if err != nil {
			return nil, nil, err
		}
		next = encoded
	}
	items := make([]apigen.Member, len(rows))
	for i, row := range rows {
		items[i] = memberResponse(row, emails)
	}
	return items, next, nil
}

func parseRole(raw apigen.Role) (authz.Role, error) {
	role := authz.Role(raw)
	if !authz.ValidRole(role) {
		return "", validationError("role", "invalid_enum")
	}
	return role, nil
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

func memberResponse(row memberRow, emails bool) apigen.Member {
	return apigen.Member{
		User: apigen.MemberUser{
			Id:        uuid.UUID(row.ID.Bytes),
			Email:     visibleEmail(row.Email, emails),
			Name:      row.Name,
			AvatarUrl: httpsAvatar(row.AvatarUrl),
		},
		Role: apigen.Role(row.Role),
	}
}

func memberUser(user db.User, emails bool) apigen.MemberUser {
	return apigen.MemberUser{
		Id:        uuid.UUID(user.ID.Bytes),
		Email:     visibleEmail(user.Email, emails),
		Name:      user.Name,
		AvatarUrl: httpsAvatar(user.AvatarUrl),
	}
}

// visibleEmail returns the email only for callers who may see member emails.
func visibleEmail(email string, emails bool) *types.Email {
	if !emails {
		return nil
	}
	value := types.Email(email)
	return &value
}

func httpsAvatar(value pgtype.Text) *string {
	if !value.Valid {
		return nil
	}
	parsed, err := url.Parse(value.String)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return nil
	}
	avatar := value.String
	return &avatar
}

func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

func roleFilter(role *apigen.Role) string {
	if role == nil {
		return ""
	}
	return string(*role)
}

func queryFilter(q *string) string {
	if q == nil {
		return ""
	}
	return *q
}

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
