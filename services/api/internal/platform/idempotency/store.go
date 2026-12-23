package idempotency

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const Header = "Idempotency-Key"

type Queryer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type Entry struct {
	RequestHash []byte
	Status      int16
	Response    []byte
	Pending     bool
}

func Hash(method, path string, body []byte) []byte {
	digest := sha256.New()
	digest.Write([]byte(method))
	digest.Write([]byte{'\n'})
	digest.Write([]byte(path))
	digest.Write([]byte{'\n'})
	digest.Write(body)
	return digest.Sum(nil)
}

// Responses can hold access tokens and share-link tokens. The table stores a hash of the
// client's key and seals each response with a key derived from it, so only a caller that
// holds the idempotency key can read a stored response.
func storedKey(key string) string {
	sum := sha256.Sum256([]byte("mirro-idempotency-key\n" + key))
	return hex.EncodeToString(sum[:])
}

func responseCipher(key string) (cipher.AEAD, error) {
	sum := sha256.Sum256([]byte("mirro-idempotency-response\n" + key))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// seal returns a JSON string value that holds the encrypted response.
func seal(key string, response []byte) ([]byte, error) {
	aead, err := responseCipher(key)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	return json.Marshal(aead.Seal(nonce, nonce, response, nil))
}

func open(key string, stored []byte) ([]byte, error) {
	var sealed []byte
	if err := json.Unmarshal(stored, &sealed); err != nil {
		return nil, err
	}
	aead, err := responseCipher(key)
	if err != nil {
		return nil, err
	}
	if len(sealed) < aead.NonceSize() {
		return nil, errors.New("idempotency response is too short")
	}
	return aead.Open(nil, sealed[:aead.NonceSize()], sealed[aead.NonceSize():], nil)
}

func Get(ctx context.Context, q Queryer, userID uuid.UUID, key string) (Entry, error) {
	var entry Entry
	var status *int16
	var response []byte
	err := q.QueryRow(ctx, "SELECT request_hash, status, response FROM idempotency_keys WHERE user_id = $1 AND key = $2", userID, storedKey(key)).Scan(&entry.RequestHash, &status, &response)
	if err != nil {
		return Entry{}, err
	}
	if status == nil {
		entry.Pending = true
		return entry, nil
	}
	entry.Status = *status
	if entry.Response, err = open(key, response); err != nil {
		return Entry{}, err
	}
	return entry, nil
}

func Resolve(entry Entry, hash []byte) (int16, []byte, error) {
	if !bytes.Equal(entry.RequestHash, hash) {
		return 0, nil, apperr.IdempotencyKeyMismatch()
	}
	if entry.Pending {
		return 0, nil, apperr.IdempotencyInProgress()
	}
	return entry.Status, entry.Response, nil
}

func Claim(ctx context.Context, q Queryer, userID uuid.UUID, key, method, path string, hash []byte) (bool, *Entry, error) {
	tag, err := q.Exec(ctx, "INSERT INTO idempotency_keys (user_id, key, method, path, request_hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, key) DO NOTHING", userID, storedKey(key), method, path, hash)
	if err != nil {
		return false, nil, err
	}
	if tag.RowsAffected() == 1 {
		return true, nil, nil
	}
	entry, err := Get(ctx, q, userID, key)
	if err != nil {
		return false, nil, err
	}
	return false, &entry, nil
}

func Complete(ctx context.Context, q Queryer, userID uuid.UUID, key string, status int16, response []byte) error {
	if len(response) == 0 {
		response = []byte("null")
	}
	sealed, err := seal(key, response)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, "UPDATE idempotency_keys SET status = $3, response = $4::jsonb WHERE user_id = $1 AND key = $2", userID, storedKey(key), status, string(sealed))
	return err
}

// Release drops a claim that has no response yet, so a retry can claim the key again.
func Release(ctx context.Context, q Queryer, userID uuid.UUID, key string) error {
	_, err := q.Exec(ctx, "DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND status IS NULL", userID, storedKey(key))
	return err
}

func Record(ctx context.Context, q Queryer, userID uuid.UUID, key, method, path string, hash []byte, status int16, response []byte) error {
	if len(response) == 0 {
		response = []byte("null")
	} else if !json.Valid(response) {
		return errors.New("idempotency response is not JSON")
	}
	sealed, err := seal(key, response)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, "INSERT INTO idempotency_keys (user_id, key, method, path, request_hash, status, response) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)", userID, storedKey(key), method, path, hash, status, string(sealed))
	return err
}

func Cleanup(ctx context.Context, q Queryer) (int64, error) {
	tag, err := q.Exec(ctx, "DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'")
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
