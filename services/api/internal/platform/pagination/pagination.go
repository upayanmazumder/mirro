package pagination

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

type Cursor struct {
	Sort string    `json:"sort"`
	Key  any       `json:"key"`
	ID   uuid.UUID `json:"id"`
}

type Codec struct{ key []byte }

func NewCodec(key string) *Codec { return &Codec{key: []byte(key)} }

func (c *Codec) Encode(cursor Cursor) (string, error) {
	payload, err := json.Marshal(cursor)
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, c.key)
	mac.Write(payload)
	sealed := append(payload, mac.Sum(nil)...)
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

func (c *Codec) Decode(raw, sort string) (Cursor, error) {
	sealed, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || len(sealed) <= sha256.Size {
		return Cursor{}, apperr.InvalidCursor()
	}
	payload, tag := sealed[:len(sealed)-sha256.Size], sealed[len(sealed)-sha256.Size:]
	mac := hmac.New(sha256.New, c.key)
	mac.Write(payload)
	if !hmac.Equal(tag, mac.Sum(nil)) {
		return Cursor{}, apperr.InvalidCursor()
	}
	var cursor Cursor
	if err = json.Unmarshal(payload, &cursor); err != nil || cursor.Sort != sort || cursor.ID == uuid.Nil {
		return Cursor{}, apperr.InvalidCursor()
	}
	return cursor, nil
}
