package aijob

import (
	"context"
	"encoding/json"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
)

type (
	Authorizer interface {
		Authorize(context.Context, uuid.UUID, uuid.UUID, authz.Capability) (authz.Role, error)
	}
	Handler struct {
		service    *Service
		authorizer Authorizer
	}
)

func NewHandler(service *Service, authorizer Authorizer) *Handler {
	return &Handler{service: service, authorizer: authorizer}
}

func (h *Handler) authorize(ctx context.Context, boardID uuid.UUID, capability authz.Capability) (uuid.UUID, error) {
	identity, err := auth.RequireIdentity(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	_, err = h.authorizer.Authorize(ctx, identity.UserID, boardID, capability)
	return identity.UserID, err
}

func (h *Handler) authorizedJob(ctx context.Context, id uuid.UUID, capability authz.Capability) (apigen.AiJob, error) {
	if _, err := auth.RequireIdentity(ctx); err != nil {
		return apigen.AiJob{}, err
	}
	job, err := h.service.Get(ctx, id)
	if err != nil {
		return job, err
	}
	_, err = h.authorize(ctx, job.BoardId, capability)
	return job, err
}

func (h *Handler) CreateAiJob(ctx context.Context, r apigen.CreateAiJobRequestObject) (apigen.CreateAiJobResponseObject, error) {
	userID, err := h.authorize(ctx, r.BoardId, authz.AiRun)
	if err != nil {
		return nil, err
	}
	var input map[string]any
	var audio *Audio
	if r.MultipartBody != nil {
		input, audio, err = voiceInput(r.MultipartBody)
	} else if r.JSONBody != nil {
		var payload []byte
		payload, err = json.Marshal(r.JSONBody)
		if err == nil {
			err = json.Unmarshal(payload, &input)
		}
	} else {
		return nil, apperr.ValidationError()
	}
	if err != nil {
		return nil, err
	}
	job, err := h.service.Create(ctx, r.BoardId, userID, input, audio)
	return apigen.CreateAiJob202JSONResponse(job), err
}

func (h *Handler) GetAiJob(ctx context.Context, r apigen.GetAiJobRequestObject) (apigen.GetAiJobResponseObject, error) {
	job, err := h.authorizedJob(ctx, r.JobId, authz.BoardRead)
	return apigen.GetAiJob200JSONResponse(job), err
}

func (h *Handler) ListAiJobs(ctx context.Context, r apigen.ListAiJobsRequestObject) (apigen.ListAiJobsResponseObject, error) {
	if _, err := h.authorize(ctx, r.BoardId, authz.BoardRead); err != nil {
		return nil, err
	}
	jobs, err := h.service.List(ctx, r.BoardId, r.Params)
	return apigen.ListAiJobs200JSONResponse(jobs), err
}

func (h *Handler) CancelAiJob(ctx context.Context, r apigen.CancelAiJobRequestObject) (apigen.CancelAiJobResponseObject, error) {
	if _, err := h.authorizedJob(ctx, r.JobId, authz.AiRun); err != nil {
		return nil, err
	}
	job, err := h.service.Transition(ctx, r.JobId, Transition{Status: "canceled", Stage: "Canceled"})
	return apigen.CancelAiJob200JSONResponse(job), err
}

func (h *Handler) RevertAiJob(ctx context.Context, r apigen.RevertAiJobRequestObject) (apigen.RevertAiJobResponseObject, error) {
	if _, err := h.authorizedJob(ctx, r.JobId, authz.AiRevert); err != nil {
		return nil, err
	}
	result, err := h.service.Revert(ctx, r.JobId)
	return apigen.RevertAiJob200JSONResponse(result), err
}
