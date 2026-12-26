package aijob

import (
	"bytes"
	"context"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/internalapigen"
)

type WorkerHandler struct {
	service *Service
	author  uuid.UUID
}

func NewWorkerHandler(service *Service, author uuid.UUID) *WorkerHandler {
	return &WorkerHandler{service: service, author: author}
}

// GetAiAuthor tells the worker which user to record as the creator of the objects a job adds.
func (h *WorkerHandler) GetAiAuthor(context.Context, internalapigen.GetAiAuthorRequestObject) (internalapigen.GetAiAuthorResponseObject, error) {
	return internalapigen.GetAiAuthor200JSONResponse{Id: h.author}, nil
}

func internalJob(job apigen.AiJob) internalapigen.AiJob {
	result := internalapigen.AiJob{Id: job.Id, BoardId: job.BoardId, Attempts: job.Attempts, Kind: internalapigen.AiJobKind(job.Kind), Status: internalapigen.AiJobStatus(job.Status), Progress: job.Progress, Stage: job.Stage, Input: job.Input, Result: job.Result, Changeset: job.Changeset, RequestedBy: job.RequestedBy, CreatedAt: job.CreatedAt, StartedAt: job.StartedAt, FinishedAt: job.FinishedAt}
	if job.Error != nil {
		code := internalapigen.ErrorCode(*job.Error)
		result.Error = &code
	}
	return result
}

func (h *WorkerHandler) StartAiJob(ctx context.Context, r internalapigen.StartAiJobRequestObject) (internalapigen.StartAiJobResponseObject, error) {
	job, err := h.service.Transition(ctx, r.Id, Transition{Status: "start", Stage: "Reading board"})
	if err != nil {
		return nil, err
	}
	return internalapigen.StartAiJob200JSONResponse(internalJob(job)), nil
}

func (h *WorkerHandler) ProgressAiJob(ctx context.Context, r internalapigen.ProgressAiJobRequestObject) (internalapigen.ProgressAiJobResponseObject, error) {
	if r.Body == nil {
		return nil, apperr.ValidationError()
	}
	if r.Body.Progress < 0 || r.Body.Progress > 100 {
		return nil, apperr.ValidationError()
	}
	job, err := h.service.Transition(ctx, r.Id, Transition{Status: "running", Progress: int16(r.Body.Progress), Stage: r.Body.Stage})
	if err != nil {
		return nil, err
	}
	return internalapigen.ProgressAiJob200JSONResponse(internalJob(job)), nil
}

func (h *WorkerHandler) CompleteAiJob(ctx context.Context, r internalapigen.CompleteAiJobRequestObject) (internalapigen.CompleteAiJobResponseObject, error) {
	if r.Body == nil {
		return nil, apperr.ValidationError()
	}
	job, err := h.service.Transition(ctx, r.Id, Transition{Status: "succeeded", Result: r.Body.Result, Changeset: r.Body.Changeset})
	if err != nil {
		return nil, err
	}
	return internalapigen.CompleteAiJob200JSONResponse(internalJob(job)), nil
}

func (h *WorkerHandler) FailAiJob(ctx context.Context, r internalapigen.FailAiJobRequestObject) (internalapigen.FailAiJobResponseObject, error) {
	if r.Body == nil || apperr.Statuses[string(r.Body.Code)] == 0 {
		return nil, apperr.ValidationError()
	}
	job, err := h.service.Transition(ctx, r.Id, Transition{Status: "failed", Stage: "Failed", Error: string(r.Body.Code)})
	if err != nil {
		return nil, err
	}
	return internalapigen.FailAiJob200JSONResponse(internalJob(job)), nil
}

// internalReactions never returns nil. The contract requires an array and a nil slice encodes as null.
func internalReactions(reactions []apigen.CommentReaction) []internalapigen.CommentReaction {
	result := make([]internalapigen.CommentReaction, len(reactions))
	for i, reaction := range reactions {
		result[i] = internalapigen.CommentReaction{Count: reaction.Count, Mine: reaction.Mine, Reaction: internalapigen.Reaction(reaction.Reaction)}
	}
	return result
}

func (h *WorkerHandler) CreateInternalThread(ctx context.Context, r internalapigen.CreateInternalThreadRequestObject) (internalapigen.CreateInternalThreadResponseObject, error) {
	if r.Body == nil {
		return nil, apperr.ValidationError()
	}
	thread, err := h.service.CreateThread(ctx, r.BoardId, apigen.ThreadInput(*r.Body))
	if err != nil {
		return nil, err
	}
	comments := make([]internalapigen.Comment, len(thread.Comments))
	for i, comment := range thread.Comments {
		comments[i] = internalapigen.Comment{
			Id: comment.Id, ThreadId: comment.ThreadId, AuthorId: comment.AuthorId,
			Author: internalapigen.CommentAuthor(comment.Author),
			Body:   comment.Body, Mentions: comment.Mentions, CreatedAt: comment.CreatedAt,
			EditedAt: comment.EditedAt, DeletedAt: comment.DeletedAt,
			Reactions: internalReactions(comment.Reactions),
		}
	}
	return internalapigen.CreateInternalThread201JSONResponse{
		Id: thread.Id, BoardId: thread.BoardId, ObjectId: thread.ObjectId,
		AnchorX: thread.AnchorX, AnchorY: thread.AnchorY, ResolvedAt: thread.ResolvedAt,
		CreatedBy: thread.CreatedBy, Author: internalapigen.CommentAuthor(thread.Author),
		CreatedAt: thread.CreatedAt, Comments: comments,
	}, nil
}

func (h *WorkerHandler) DeleteInternalThread(ctx context.Context, r internalapigen.DeleteInternalThreadRequestObject) (internalapigen.DeleteInternalThreadResponseObject, error) {
	if err := h.service.DeleteThread(ctx, r.ThreadId); err != nil {
		return nil, err
	}
	return internalapigen.DeleteInternalThread204Response{}, nil
}

func (h *WorkerHandler) GetAiJobAudio(ctx context.Context, r internalapigen.GetAiJobAudioRequestObject) (internalapigen.GetAiJobAudioResponseObject, error) {
	audio, err := h.service.Audio(ctx, r.Id)
	if err != nil {
		return nil, err
	}
	body := bytes.NewReader(audio.Data)
	if audio.ContentType == "audio/ogg" {
		return internalapigen.GetAiJobAudio200AudiooggResponse{Body: body, ContentLength: int64(len(audio.Data))}, nil
	}
	return internalapigen.GetAiJobAudio200AudiowebmResponse{Body: body, ContentLength: int64(len(audio.Data))}, nil
}
