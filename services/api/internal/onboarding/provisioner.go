package onboarding

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
)

type Provisioner struct {
	workspaces *workspace.Service
	boards     *board.Service
}

func NewProvisioner(workspaces *workspace.Service, boards *board.Service) *Provisioner {
	return &Provisioner{workspaces: workspaces, boards: boards}
}

func (p *Provisioner) Provision(ctx context.Context, userID uuid.UUID, name string) error {
	first, _, _ := strings.Cut(strings.TrimSpace(name), " ")
	created, err := p.workspaces.Create(ctx, userID, first+"'s workspace")
	if err != nil {
		return fmt.Errorf("create welcome workspace: %w", err)
	}
	template := apigen.CreateBoardInputTemplate("welcome")
	if _, err = p.boards.Create(ctx, created.Id, userID, apigen.CreateBoardInput{Name: "Welcome to Mirro", Template: &template}); err != nil {
		return fmt.Errorf("create welcome board: %w", err)
	}
	return nil
}
