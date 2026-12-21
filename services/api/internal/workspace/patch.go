package workspace

import (
	"encoding/json"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace/db"
)

func workspacePatch(input apigen.WorkspacePatch) (db.UpdateWorkspaceParams, error) {
	params := db.UpdateWorkspaceParams{SetIcon: len(input.Icon) > 0}
	if input.Name != nil {
		n := utf8.RuneCountInString(*input.Name)
		if n < 1 {
			return params, validationError("name", "too_short")
		}
		if n > 200 {
			return params, validationError("name", "too_long")
		}
		params.Name = pgtype.Text{String: *input.Name, Valid: true}
	}
	if params.SetIcon {
		var icon *string
		if err := json.Unmarshal(input.Icon, &icon); err != nil {
			return params, validationError("icon", "invalid_format")
		}
		if icon != nil {
			if utf8.RuneCountInString(*icon) > 8 {
				return params, validationError("icon", "too_long")
			}
			params.Icon = pgtype.Text{String: *icon, Valid: true}
		}
	}
	if input.Color != nil {
		switch *input.Color {
		case "tomato", "butter", "mint", "sky", "lilac", "sand":
			params.Color = pgtype.Text{String: string(*input.Color), Valid: true}
		default:
			return params, validationError("color", "invalid_enum")
		}
	}
	return params, nil
}
