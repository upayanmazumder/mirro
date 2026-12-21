package aijob

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/aijob/db"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

type Transition struct {
	Status            string
	Progress          int16
	Stage             string
	Result, Changeset map[string]any
	Error             string
}

func (s *Service) Transition(ctx context.Context, id uuid.UUID, change Transition) (apigen.AiJob, error) {
	var updated db.AiJob
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		current, err := q.LockJob(ctx, pgUUID(id))
		if err != nil {
			return jobError(err)
		}
		if change.Status == "running" && current.Status == "canceled" {
			updated = current
			return nil
		}
		params := db.TransitionJobParams{ID: pgUUID(id), Status: change.Status, Progress: change.Progress, Stage: change.Stage, Result: current.Result, Changeset: current.Changeset}
		switch change.Status {
		case "start":
			params.Status = "running"
			params.Allowed = []string{"queued"}
			params.AttemptDelta = 1
		case "running":
			params.Allowed = []string{"running"}
		case "succeeded":
			params.Allowed = []string{"running"}
			params.Progress = 100
			params.Stage = "Done"
			params.Result, err = json.Marshal(change.Result)
			if err != nil {
				return err
			}
			params.Changeset, err = json.Marshal(change.Changeset)
			if err != nil {
				return err
			}
		case "failed":
			params.Allowed = []string{"queued", "running"}
			params.Error = pgtype.Text{String: change.Error, Valid: true}
		case "canceled":
			params.Allowed = []string{"queued", "running"}
		default:
			return apperr.AiJobStateConflict()
		}
		updated, err = q.TransitionJob(ctx, params)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.AiJobStateConflict()
		}
		if err != nil {
			return err
		}
		if updated.Status != "running" {
			if err = q.DeleteJobAudio(ctx, updated.ID); err != nil {
				return err
			}
		}
		return publish(ctx, tx, updated)
	})
	if err != nil {
		return apigen.AiJob{}, err
	}
	return response(updated)
}

func (s *Service) Revert(ctx context.Context, id uuid.UUID) (apigen.RevertResult, error) {
	var result apigen.RevertResult
	err := postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		current, err := q.LockJob(ctx, pgUUID(id))
		if err != nil {
			return jobError(err)
		}
		if current.Status != "succeeded" || len(current.Changeset) == 0 {
			return apperr.NotRevertible()
		}
		if current.Kind == "critique" {
			result, err = s.revertThreads(ctx, current.Changeset)
		} else {
			result.Reverted, result.SkippedConflicts, err = s.sync.RevertChangeset(ctx, uuid.UUID(current.BoardID.Bytes), string(current.Changeset), "ai-revert:"+id.String())
		}
		if err != nil {
			return err
		}
		updated, err := q.TransitionJob(ctx, db.TransitionJobParams{ID: current.ID, Allowed: []string{"succeeded"}, Status: "reverted", Progress: current.Progress, Stage: current.Stage, Result: current.Result, Changeset: current.Changeset})
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.AiJobStateConflict()
		}
		if err != nil {
			return err
		}
		return publish(ctx, tx, updated)
	})
	return result, err
}

func (s *Service) Audio(ctx context.Context, id uuid.UUID) (Audio, error) {
	audio, err := db.New(s.pool).GetJobAudio(ctx, pgUUID(id))
	if err != nil {
		return Audio{}, jobError(err)
	}
	return Audio{ContentType: audio.ContentType, Data: audio.Data}, nil
}
