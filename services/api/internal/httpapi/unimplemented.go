package httpapi

import (
	"context"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type unimplemented struct{}

func (unimplemented) GetAiJob(context.Context, apigen.GetAiJobRequestObject) (apigen.GetAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CancelAiJob(context.Context, apigen.CancelAiJobRequestObject) (apigen.CancelAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) RevertAiJob(context.Context, apigen.RevertAiJobRequestObject) (apigen.RevertAiJobResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) ListAiJobs(context.Context, apigen.ListAiJobsRequestObject) (apigen.ListAiJobsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) CreateAiJob(context.Context, apigen.CreateAiJobRequestObject) (apigen.CreateAiJobResponseObject, error) {
	return nil, pendingFeature{}
}
