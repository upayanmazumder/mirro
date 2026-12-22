package comment

import (
	"regexp"
	"strings"

	"github.com/google/uuid"
)

var (
	mentionPattern = regexp.MustCompile(`@\[[^\]\r\n]*\]\(user:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)`)
	mentionLabel   = regexp.MustCompile(`@\[([^\]\r\n]*)\]\(user:[^)\r\n]*\)`)
)

// StripMentions replaces each mention with its plain label, so the text keeps its meaning
// but no longer refers to a user.
func StripMentions(body string) string {
	return mentionLabel.ReplaceAllString(body, "@$1")
}

// ParseMentions returns mentioned user ids in first-seen order.
func ParseMentions(body string) []uuid.UUID {
	matches := mentionPattern.FindAllStringSubmatch(body, -1)
	if len(matches) == 0 {
		return nil
	}
	seen := make(map[uuid.UUID]struct{}, len(matches))
	ids := make([]uuid.UUID, 0, len(matches))
	for _, match := range matches {
		id, err := uuid.Parse(strings.TrimSpace(match[1]))
		if err != nil {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	return ids
}
