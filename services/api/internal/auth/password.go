package auth

import (
	"fmt"

	"github.com/alexedwards/argon2id"
)

// argonMemory is in KiB. hashgate.go sizes its concurrency from it.
const argonMemory = 64 * 1024

var argonParams = &argon2id.Params{
	Memory:      argonMemory,
	Iterations:  3,
	Parallelism: 2,
	SaltLength:  16,
	KeyLength:   32,
}

func HashPassword(password string) (string, error) {
	hash, err := argon2id.CreateHash(password, argonParams)
	if err != nil {
		return "", fmt.Errorf("password hash: %w", err)
	}
	return hash, nil
}

func VerifyPassword(password, encoded string) (bool, error) {
	return argon2id.ComparePasswordAndHash(password, encoded)
}
