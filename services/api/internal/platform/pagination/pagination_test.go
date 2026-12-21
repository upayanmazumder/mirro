package pagination

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func isInvalidCursor(err error) bool {
	var domain *apperr.Error
	return errors.As(err, &domain) && domain.Code == "invalid_cursor"
}

func TestCursorRoundTrip(t *testing.T) {
	codec := NewCodec("cursor-secret")
	id := uuid.New()
	for _, key := range []any{"alpha", 42.5, map[string]any{"name": "beta"}} {
		raw, err := codec.Encode(Cursor{Sort: "name", Key: key, ID: id})
		if err != nil {
			t.Fatal(err)
		}
		cursor, err := codec.Decode(raw, "name")
		if err != nil {
			t.Fatal(err)
		}
		if cursor.Sort != "name" || cursor.ID != id || cursor.Key == nil {
			t.Fatalf("cursor=%+v", cursor)
		}
	}
}

func TestCursorRejectsInvalidInput(t *testing.T) {
	codec := NewCodec("cursor-secret")
	raw, err := codec.Encode(Cursor{Sort: "name", Key: "alpha", ID: uuid.New()})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = codec.Decode(raw, "updated_at"); !isInvalidCursor(err) {
		t.Fatalf("sort mismatch err=%v", err)
	}
	if _, err = codec.Decode("not-base64", "name"); !isInvalidCursor(err) {
		t.Fatalf("bad base64 err=%v", err)
	}
	if _, err = codec.Decode(base64.RawURLEncoding.EncodeToString([]byte("short")), "name"); !isInvalidCursor(err) {
		t.Fatalf("short err=%v", err)
	}
	tampered := []byte(raw)
	tampered[len(tampered)-1] ^= 1
	if _, err = codec.Decode(string(tampered), "name"); !isInvalidCursor(err) {
		t.Fatalf("tampered err=%v", err)
	}
	other := NewCodec("other-secret")
	if _, err = other.Decode(raw, "name"); !isInvalidCursor(err) {
		t.Fatalf("wrong key err=%v", err)
	}
	missingID, err := codec.Encode(Cursor{Sort: "name", Key: "alpha"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = codec.Decode(missingID, "name"); !isInvalidCursor(err) {
		t.Fatalf("missing id err=%v", err)
	}
	payload := []byte("{broken")
	mac := hmac.New(sha256.New, []byte("cursor-secret"))
	mac.Write(payload)
	sealed := append(payload, mac.Sum(nil)...)
	badJSON := base64.RawURLEncoding.EncodeToString(sealed)
	if _, err = codec.Decode(badJSON, "name"); !isInvalidCursor(err) {
		t.Fatalf("bad json err=%v", err)
	}
}
