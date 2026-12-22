package aijob

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/aijob/db"
	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/events"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
)

type (
	Limiter interface {
		Allow(context.Context, string, string, int64, time.Duration) (bool, error)
	}
	Reverter interface {
		RevertChangeset(context.Context, uuid.UUID, string, string) (int, int, error)
	}
	Service struct {
		pool    *pgxpool.Pool
		codec   *pagination.Codec
		limiter Limiter
		sync    Reverter
		threads Threads
	}
)

func NewService(pool *pgxpool.Pool, codec *pagination.Codec, limiter Limiter, sync Reverter, threads Threads) *Service {
	return &Service{pool: pool, codec: codec, limiter: limiter, sync: sync, threads: threads}
}

type Audio struct {
	ContentType string
	Data        []byte
}

func (s *Service) Create(ctx context.Context, boardID, userID uuid.UUID, input map[string]any, audio *Audio) (apigen.AiJob, error) {
	kind, ok := input["kind"].(string)
	if !ok || (kind != "cluster" && kind != "diagram" && kind != "summary" && kind != "critique" && kind != "voice") {
		return apigen.AiJob{}, apperr.ValidationError()
	}
	if err := s.checkRate(ctx, boardID, userID); err != nil {
		return apigen.AiJob{}, err
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return apigen.AiJob{}, err
	}
	var created db.AiJob
	err = postgres.InTx(ctx, s.pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		if createErr := checkActive(ctx, q, userID); createErr != nil {
			return createErr
		}
		var createErr error
		created, createErr = q.CreateJob(ctx, db.CreateJobParams{BoardID: pgUUID(boardID), Kind: kind, Input: payload, RequestedBy: pgUUID(userID)})
		if createErr != nil {
			return createErr
		}
		if audio != nil {
			if createErr = q.StoreJobAudio(ctx, db.StoreJobAudioParams{JobID: created.ID, ContentType: audio.ContentType, Data: audio.Data}); createErr != nil {
				return createErr
			}
		}
		stream := "mirro:ai-jobs"
		if kind == "voice" {
			stream = "mirro:voice-jobs"
		}
		if createErr = events.Enqueue(ctx, tx, stream, uuid.UUID(created.ID.Bytes).String()); createErr != nil {
			return createErr
		}
		return publish(ctx, tx, created)
	})
	if err != nil {
		return apigen.AiJob{}, err
	}
	return response(created)
}

// Jobs share one worker queue. Board limits alone let one account spread jobs over many boards,
// so each account also has a rate and a cap on unfinished jobs.
const (
	boardJobLimit   = 10
	userJobLimit    = 30
	jobWindow       = 10 * time.Minute
	userActiveLimit = 10
)

func (s *Service) checkRate(ctx context.Context, boardID, userID uuid.UUID) error {
	for _, bucket := range []struct {
		name, key string
		limit     int64
	}{
		{"ai-jobs", boardID.String(), boardJobLimit},
		{"ai-jobs-user", userID.String(), userJobLimit},
	} {
		allowed, err := s.limiter.Allow(ctx, bucket.name, bucket.key, bucket.limit, jobWindow)
		if err != nil {
			return err
		}
		if !allowed {
			return apperr.RateLimited()
		}
	}
	return nil
}

func checkActive(ctx context.Context, q *db.Queries, userID uuid.UUID) error {
	if err := q.LockRequesterJobs(ctx, pgUUID(userID)); err != nil {
		return err
	}
	active, err := q.CountActiveJobsByRequester(ctx, pgUUID(userID))
	if err != nil {
		return err
	}
	if active >= userActiveLimit {
		return apperr.RateLimited()
	}
	return nil
}

func (s *Service) Get(ctx context.Context, id uuid.UUID) (apigen.AiJob, error) {
	job, err := db.New(s.pool).GetJob(ctx, pgUUID(id))
	if err != nil {
		return apigen.AiJob{}, jobError(err)
	}
	return response(job)
}

func (s *Service) List(ctx context.Context, boardID uuid.UUID, params apigen.ListAiJobsParams) (apigen.AiJobList, error) {
	limit := 50
	if params.Limit != nil {
		limit = *params.Limit
	}
	if limit < 1 || limit > 200 {
		return apigen.AiJobList{}, apperr.ValidationError()
	}
	status, kind := "", ""
	if params.Status != nil {
		status = string(*params.Status)
	}
	if params.Kind != nil {
		kind = string(*params.Kind)
	}
	if params.Sort != nil && string(*params.Sort) != "-created_at" {
		return apigen.AiJobList{}, apperr.ValidationError()
	}
	sort := "-created_at:" + boardID.String() + ":" + status + ":" + kind
	cursorKey := ""
	cursorID := uuid.Nil
	if params.Cursor != nil {
		cursor, err := s.codec.Decode(*params.Cursor, sort)
		if err != nil {
			return apigen.AiJobList{}, err
		}
		key, ok := cursor.Key.(string)
		if !ok {
			return apigen.AiJobList{}, apperr.InvalidCursor()
		}
		if _, err = time.Parse(time.RFC3339Nano, key); err != nil {
			return apigen.AiJobList{}, apperr.InvalidCursor()
		}
		cursorKey, cursorID = key, cursor.ID
	}
	jobs, err := db.New(s.pool).ListJobs(ctx, db.ListJobsParams{BoardID: pgUUID(boardID), Status: status, Kind: kind, CursorKey: cursorKey, CursorID: pgUUID(cursorID), Limit: int32(limit + 1)})
	if err != nil {
		return apigen.AiJobList{}, err
	}
	result := apigen.AiJobList{Items: make([]apigen.AiJob, 0, min(len(jobs), limit))}
	if len(jobs) > limit {
		last := jobs[limit-1]
		next, encodeErr := s.codec.Encode(pagination.Cursor{Sort: sort, Key: last.CreatedAt.Time.Format(time.RFC3339Nano), ID: uuid.UUID(last.ID.Bytes)})
		if encodeErr != nil {
			return result, encodeErr
		}
		result.NextCursor = &next
		jobs = jobs[:limit]
	}
	for _, job := range jobs {
		item, decodeErr := response(job)
		if decodeErr != nil {
			return result, decodeErr
		}
		result.Items = append(result.Items, item)
	}
	return result, nil
}
func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }
func jobError(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.AiJobNotFound()
	}
	return err
}

func response(job db.AiJob) (apigen.AiJob, error) {
	result := apigen.AiJob{Id: uuid.UUID(job.ID.Bytes), BoardId: uuid.UUID(job.BoardID.Bytes), Kind: apigen.AiJobKind(job.Kind), Status: apigen.AiJobStatus(job.Status), Progress: int(job.Progress), Stage: job.Stage, Attempts: int(job.Attempts), RequestedBy: uuid.UUID(job.RequestedBy.Bytes), CreatedAt: job.CreatedAt.Time}
	if err := json.Unmarshal(job.Input, &result.Input); err != nil {
		return result, err
	}
	if job.Result != nil {
		if err := json.Unmarshal(job.Result, &result.Result); err != nil {
			return result, err
		}
	}
	if job.Changeset != nil {
		if err := json.Unmarshal(job.Changeset, &result.Changeset); err != nil {
			return result, err
		}
	}
	if job.Error.Valid {
		code := apigen.ErrorCode(job.Error.String)
		result.Error = &code
	}
	if job.StartedAt.Valid {
		result.StartedAt = &job.StartedAt.Time
	}
	if job.FinishedAt.Valid {
		result.FinishedAt = &job.FinishedAt.Time
	}
	return result, nil
}

func publish(ctx context.Context, tx pgx.Tx, job db.AiJob) error {
	boardID := uuid.UUID(job.BoardID.Bytes)
	return events.Publish(ctx, tx, "mirro:board:"+boardID.String()+":events", apigen.AiJobUpdatedEvent{Type: apigen.AiJobUpdated, BoardId: boardID, JobId: uuid.UUID(job.ID.Bytes), Status: apigen.AiJobStatus(job.Status)})
}
