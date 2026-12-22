package aijob

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/aijob/db"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

type Threads interface {
	CreateInternalThread(context.Context, uuid.UUID, uuid.UUID, apigen.ThreadInput) (apigen.Thread, error)
	DeleteInternalThread(context.Context, uuid.UUID) error
}

// EnsureAuthor returns the system user that Mo's comments and objects are credited to.
func (s *Service) EnsureAuthor(ctx context.Context) (uuid.UUID, error) {
	author, err := db.New(s.pool).EnsureSystemAuthor(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	return uuid.UUID(author.Bytes), nil
}

func (s *Service) CreateThread(ctx context.Context, boardID uuid.UUID, input apigen.ThreadInput) (apigen.Thread, error) {
	author, err := s.EnsureAuthor(ctx)
	if err != nil {
		return apigen.Thread{}, err
	}
	return s.threads.CreateInternalThread(ctx, boardID, author, input)
}

func (s *Service) DeleteThread(ctx context.Context, threadID uuid.UUID) error {
	return s.threads.DeleteInternalThread(ctx, threadID)
}

func (s *Service) revertThreads(ctx context.Context, changeset []byte) (apigen.RevertResult, error) {
	var data struct {
		ThreadIDs []uuid.UUID `json:"comment_thread_ids"`
	}
	if err := json.Unmarshal(changeset, &data); err != nil {
		return apigen.RevertResult{}, err
	}
	var result apigen.RevertResult
	for _, id := range data.ThreadIDs {
		err := s.threads.DeleteInternalThread(ctx, id)
		if err != nil {
			var domain *apperr.Error
			if errors.As(err, &domain) && domain.Code == "thread_not_found" {
				result.SkippedConflicts++
				continue
			}
			return result, err
		}
		result.Reverted++
	}
	return result, nil
}
