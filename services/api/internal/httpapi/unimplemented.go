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

func (unimplemented) ListVersions(context.Context, apigen.ListVersionsRequestObject) (apigen.ListVersionsResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) SaveVersion(context.Context, apigen.SaveVersionRequestObject) (apigen.SaveVersionResponseObject, error) {
	return nil, pendingFeature{}
}

func (unimplemented) RestoreVersion(context.Context, apigen.RestoreVersionRequestObject) (apigen.RestoreVersionResponseObject, error) {
	return nil, pendingFeature{}
}
