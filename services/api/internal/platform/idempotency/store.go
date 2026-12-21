package idempotency

import (
	"bytes"
	"context"
	"crypto/sha256"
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

func Get(ctx context.Context, q Queryer, userID uuid.UUID, key string) (Entry, error) {
	var entry Entry
	var status *int16
	var response []byte
	err := q.QueryRow(ctx, "SELECT request_hash, status, response FROM idempotency_keys WHERE user_id = $1 AND key = $2", userID, key).Scan(&entry.RequestHash, &status, &response)
	if err != nil {
		return Entry{}, err
	}
	if status == nil {
		entry.Pending = true
	} else {
		entry.Status = *status
		entry.Response = response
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
	tag, err := q.Exec(ctx, "INSERT INTO idempotency_keys (user_id, key, method, path, request_hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, key) DO NOTHING", userID, key, method, path, hash)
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
	_, err := q.Exec(ctx, "UPDATE idempotency_keys SET status = $3, response = $4::jsonb WHERE user_id = $1 AND key = $2", userID, key, status, string(response))
	return err
}

func Record(ctx context.Context, q Queryer, userID uuid.UUID, key, method, path string, hash []byte, status int16, response []byte) error {
	if len(response) == 0 {
		response = []byte("null")
	} else if !json.Valid(response) {
		return errors.New("idempotency response is not JSON")
	}
	_, err := q.Exec(ctx, "INSERT INTO idempotency_keys (user_id, key, method, path, request_hash, status, response) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)", userID, key, method, path, hash, status, string(response))
	return err
}

func Cleanup(ctx context.Context, q Queryer) (int64, error) {
	tag, err := q.Exec(ctx, "DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours'")
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
