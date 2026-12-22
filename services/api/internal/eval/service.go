package eval

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/oklog/ulid/v2"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/eval/db"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
)

const (
	rateLimit  = 10
	rateWindow = 10 * time.Minute
	// evalDomain marks accounts that eval sessions create. Signup rejects this domain.
	evalDomain    = "eval.mirro.local"
	tokenLifetime = 24 * time.Hour
	// foreignKeyViolation is the Postgres error code 23503.
	foreignKeyViolation = "23503"
	tokenPrefix         = "mro_"
	tokenBytes          = 32
)

type roleSpec struct {
	role  authz.Role
	label string
}

var roles = []roleSpec{
	{role: authz.RoleOwner, label: "owner"},
	{role: authz.RoleEditor, label: "editor"},
	{role: authz.RoleCommenter, label: "commenter"},
	{role: authz.RoleViewer, label: "viewer"},
}

type Service struct {
	pool    *pgxpool.Pool
	limiter *ratelimit.Limiter
	enabled bool
	now     func() time.Time
}

func NewService(pool *pgxpool.Pool, limiter *ratelimit.Limiter, enabled bool) *Service {
	return &Service{pool: pool, limiter: limiter, enabled: enabled, now: time.Now}
}

func (s *Service) Create(ctx context.Context, ip string) (apigen.EvalSession, error) {
	if !s.enabled {
		return apigen.EvalSession{}, apperr.NotFound()
	}
	if ip == "" {
		ip = "unknown"
	}
	allowed, err := s.limiter.Allow(ctx, "eval", ip, rateLimit, rateWindow)
	if err != nil {
		return apigen.EvalSession{}, err
	}
	if !allowed {
		return apigen.EvalSession{}, apperr.RateLimited()
	}
	now := s.now().UTC()
	tokens, err := newTokens(len(roles))
	if err != nil {
		return apigen.EvalSession{}, err
	}
	var boardID pgtype.UUID
	err = postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		suffix := ulid.Make().String()
		userIDs := make([]pgtype.UUID, len(roles))
		for i, spec := range roles {
			id, err := q.CreateEvalUser(ctx, db.CreateEvalUserParams{
				Email: fmt.Sprintf("eval-%s-%s@%s", spec.label, suffix, evalDomain),
				Name:  "Eval " + title(spec.label),
			})
			if err != nil {
				return err
			}
			userIDs[i] = id
		}
		workspaceID, err := q.CreateEvalWorkspace(ctx, db.CreateEvalWorkspaceParams{
			Name:      "Eval " + now.Format(time.RFC3339),
			CreatedBy: userIDs[0],
		})
		if err != nil {
			return err
		}
		for i, spec := range roles {
			if err = q.AddEvalWorkspaceMember(ctx, db.AddEvalWorkspaceMemberParams{
				WorkspaceID: workspaceID,
				UserID:      userIDs[i],
				Role:        string(spec.role),
			}); err != nil {
				return err
			}
		}
		board, err := q.CreateEvalBoard(ctx, db.CreateEvalBoardParams{
			WorkspaceID: workspaceID,
			Name:        "Eval board",
			CreatedBy:   userIDs[0],
		})
		if err != nil {
			return err
		}
		for i, spec := range roles {
			if err = q.AddEvalBoardMember(ctx, db.AddEvalBoardMemberParams{
				BoardID: board,
				UserID:  userIDs[i],
				Role:    string(spec.role),
			}); err != nil {
				return err
			}
			if err = q.CreateEvalAPIToken(ctx, db.CreateEvalAPITokenParams{
				UserID:    userIDs[i],
				Name:      "eval-" + spec.label,
				TokenHash: tokens[i].hash,
				ExpiresAt: pgtype.Timestamptz{Time: now.Add(tokenLifetime), Valid: true},
			}); err != nil {
				return err
			}
		}
		boardID = board
		return nil
	})
	if err != nil {
		return apigen.EvalSession{}, err
	}
	return apigen.EvalSession{
		BoardId:        uuid.UUID(boardID.Bytes),
		OwnerToken:     tokens[0].raw,
		EditorToken:    tokens[1].raw,
		CommenterToken: tokens[2].raw,
		ViewerToken:    tokens[3].raw,
	}, nil
}

// Cleanup removes eval workspaces and eval accounts with their tokens after 48 hours.
// An eval account that still owns content elsewhere stays until that content is gone.
func Cleanup(ctx context.Context, pool *pgxpool.Pool) error {
	return postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if _, err := q.DeleteOldEvalWorkspaces(ctx, evalDomain); err != nil {
			return err
		}
		users, err := q.ListOldEvalUsers(ctx, evalDomain)
		if err != nil {
			return err
		}
		for _, user := range users {
			if err = deleteEvalUser(ctx, tx, user); err != nil {
				return err
			}
		}
		return nil
	})
}

func deleteEvalUser(ctx context.Context, tx pgx.Tx, user pgtype.UUID) error {
	savepoint, err := tx.Begin(ctx)
	if err != nil {
		return err
	}
	if _, err = db.New(savepoint).DeleteEvalUser(ctx, user); err != nil {
		_ = savepoint.Rollback(ctx)
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == foreignKeyViolation {
			return nil
		}
		return err
	}
	return savepoint.Commit(ctx)
}

type tokenPair struct {
	raw  string
	hash []byte
}

func newTokens(count int) ([]tokenPair, error) {
	tokens := make([]tokenPair, count)
	for i := range tokens {
		raw, err := newAPIToken()
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256([]byte(raw))
		tokens[i] = tokenPair{raw: raw, hash: sum[:]}
	}
	return tokens, nil
}

func newAPIToken() (string, error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return tokenPrefix + base64.RawURLEncoding.EncodeToString(raw), nil
}

func title(label string) string {
	return strings.ToUpper(label[:1]) + label[1:]
}
