package workspace

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace/db"
)

const (
	demoWorkspaceName = "Mirro demo"
	systemUserEmail   = "mirro-ai@mirro.local"
	systemUserName    = "Mirro AI"
)

type demoMember struct {
	email, name string
	role        authz.Role
}

var demoMembers = []demoMember{
	{email: "owner@mirro.demo", name: "Olive Owner", role: authz.RoleOwner},
	{email: "editor@mirro.demo", name: "Eddie Editor", role: authz.RoleEditor},
	{email: "commenter@mirro.demo", name: "Cora Commenter", role: authz.RoleCommenter},
	{email: "viewer@mirro.demo", name: "Vic Viewer", role: authz.RoleViewer},
}

type demoBoard struct {
	name, template string
}

var demoBoards = []demoBoard{
	{name: "Sprint 42 retro", template: "retro"},
	{name: "URL shortener design"},
}

func SeedDemo(ctx context.Context, pool *pgxpool.Pool, password string) error {
	if password == "" {
		return errors.New("demo password is required")
	}
	passwordHash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	return postgres.InTx(ctx, pool, func(tx pgx.Tx) error {
		q := db.New(tx)
		users, err := upsertDemoUsers(ctx, q, passwordHash)
		if err != nil {
			return err
		}
		if _, err = q.UpsertSystemUser(ctx, db.UpsertSystemUserParams{Email: systemUserEmail, Name: systemUserName}); err != nil {
			return err
		}
		owner := users[0]
		demoWorkspace, err := findOrCreateWorkspace(ctx, q, owner.ID)
		if err != nil {
			return err
		}
		for i, member := range demoMembers {
			if err = q.UpsertWorkspaceMember(ctx, db.UpsertWorkspaceMemberParams{WorkspaceID: demoWorkspace.ID, UserID: users[i].ID, Role: string(member.role)}); err != nil {
				return err
			}
		}
		return ensureDemoBoards(ctx, q, demoWorkspace.ID, owner.ID)
	})
}

func upsertDemoUsers(ctx context.Context, q *db.Queries, passwordHash string) ([]db.User, error) {
	users := make([]db.User, len(demoMembers))
	for i, member := range demoMembers {
		user, err := q.UpsertDemoUser(ctx, db.UpsertDemoUserParams{Email: member.email, Name: member.name, PasswordHash: pgtype.Text{String: passwordHash, Valid: true}})
		if err != nil {
			return nil, err
		}
		users[i] = user
	}
	return users, nil
}

func findOrCreateWorkspace(ctx context.Context, q *db.Queries, ownerID pgtype.UUID) (db.Workspace, error) {
	found, err := q.FindWorkspaceByNameAndCreator(ctx, db.FindWorkspaceByNameAndCreatorParams{Name: demoWorkspaceName, CreatedBy: ownerID})
	if err == nil {
		return found, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return db.Workspace{}, err
	}
	return q.CreateWorkspace(ctx, db.CreateWorkspaceParams{Name: demoWorkspaceName, CreatedBy: ownerID})
}

func ensureDemoBoards(ctx context.Context, q *db.Queries, workspaceID, ownerID pgtype.UUID) error {
	for _, board := range demoBoards {
		_, err := q.FindDemoBoard(ctx, db.FindDemoBoardParams{WorkspaceID: workspaceID, Name: board.name})
		if err == nil {
			continue
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		template := pgtype.Text{String: board.template, Valid: board.template != ""}
		created, err := q.CreateDemoBoard(ctx, db.CreateDemoBoardParams{WorkspaceID: workspaceID, Name: board.name, Template: template, CreatedBy: ownerID})
		if err != nil {
			return err
		}
		if err = q.AddDemoBoardOwner(ctx, db.AddDemoBoardOwnerParams{BoardID: created.ID, UserID: ownerID}); err != nil {
			return err
		}
	}
	return nil
}
