package httpapi

import (
	"context"
	"sync"
	"time"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func (s *Server) GetLiveness(context.Context, apigen.GetLivenessRequestObject) (apigen.GetLivenessResponseObject, error) {
	return apigen.GetLiveness200JSONResponse{Status: apigen.HealthStatusOk}, nil
}

func (s *Server) GetReadiness(ctx context.Context, _ apigen.GetReadinessRequestObject) (apigen.GetReadinessResponseObject, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	checks := []Pinger{s.dependencies.Postgres, s.dependencies.Valkey, s.dependencies.Sync}
	statuses := make([]apigen.ServiceStatus, len(checks))
	var group sync.WaitGroup
	for i, check := range checks {
		group.Go(func() {
			statuses[i] = apigen.ServiceStatus("ok")
			if err := check.Ping(ctx); err != nil {
				statuses[i] = apigen.ServiceStatus("unavailable")
			}
		})
	}
	group.Wait()
	response := apigen.Readiness{Status: apigen.ServiceStatus("ok")}
	response.Dependencies.Postgres = statuses[0]
	response.Dependencies.Valkey = statuses[1]
	response.Dependencies.Sync = statuses[2]
	for _, status := range statuses {
		if status != "ok" {
			response.Status = apigen.ServiceStatus("unavailable")
			return apigen.GetReadiness503JSONResponse(response), nil
		}
	}
	return apigen.GetReadiness200JSONResponse(response), nil
}
