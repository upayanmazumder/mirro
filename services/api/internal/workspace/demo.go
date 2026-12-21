package workspace

import (
	"context"
	"embed"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace/db"
)

//go:embed demo/*.json
var demoContent embed.FS

func fillDemoBoards(ctx context.Context, q *db.Queries, workspaceID, ownerID pgtype.UUID, sync DemoSync) error {
	files := []string{"sprint-42-retro", "url-shortener-design"}
	for i, definition := range demoBoards {
		found, err := q.FindDemoBoard(ctx, db.FindDemoBoardParams{WorkspaceID: workspaceID, Name: definition.name})
		if err != nil {
			return err
		}
		boardID := uuid.UUID(found.ID.Bytes)
		objects, err := sync.GetObjects(ctx, boardID)
		if err != nil {
			return fmt.Errorf("read demo board %q: %w", definition.name, err)
		}
		if len(objects) != 0 {
			continue
		}
		data, err := demoContent.ReadFile("demo/" + files[i] + ".json")
		if err != nil {
			return err
		}
		mutations, err := board.TemplateMutations(data)
		if err != nil {
			return fmt.Errorf("decode demo board %q: %w", definition.name, err)
		}
		if _, _, err = sync.ApplyMutations(ctx, boardID, uuid.UUID(ownerID.Bytes), "template", mutations); err != nil {
			return fmt.Errorf("fill demo board %q: %w", definition.name, err)
		}
	}
	return nil
}
