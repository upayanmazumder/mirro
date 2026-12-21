package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	argonMemory  = 64 * 1024
	argonTime    = 3
	argonThreads = 2
	argonKeyLen  = 32
	argonSaltLen = 16
)

var errInvalidHash = errors.New("invalid password hash")

func HashPassword(password string) (string, error) {
	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("password salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	encodedSalt := base64.RawStdEncoding.EncodeToString(salt)
	encodedKey := base64.RawStdEncoding.EncodeToString(key)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, argonMemory, argonTime, argonThreads, encodedSalt, encodedKey), nil
}

func VerifyPassword(password, encoded string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false, errInvalidHash
	}
	version, err := parseVersion(parts[2])
	if err != nil || version != argon2.Version {
		return false, errInvalidHash
	}
	memory, iterations, threads, err := parseParams(parts[3])
	if err != nil {
		return false, errInvalidHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, errInvalidHash
	}
	expected, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(expected) == 0 || len(expected) > 1024 {
		return false, errInvalidHash
	}
	actual := argon2.IDKey([]byte(password), salt, iterations, memory, threads, uint32(len(expected))) //nolint:gosec // The decoded hash length is capped at 1024 bytes.
	return subtle.ConstantTimeCompare(actual, expected) == 1, nil
}

func parseVersion(raw string) (int, error) {
	value, ok := strings.CutPrefix(raw, "v=")
	if !ok {
		return 0, errInvalidHash
	}
	return strconv.Atoi(value)
}

func parseParams(raw string) (uint32, uint32, uint8, error) {
	fields := strings.Split(raw, ",")
	if len(fields) != 3 {
		return 0, 0, 0, errInvalidHash
	}
	memory, err := parseUint32(strings.TrimPrefix(fields[0], "m="))
	if err != nil {
		return 0, 0, 0, err
	}
	iterations, err := parseUint32(strings.TrimPrefix(fields[1], "t="))
	if err != nil {
		return 0, 0, 0, err
	}
	threads, err := parseUint32(strings.TrimPrefix(fields[2], "p="))
	if err != nil || threads > 255 {
		return 0, 0, 0, errInvalidHash
	}
	return memory, iterations, uint8(threads), nil
}

func parseUint32(raw string) (uint32, error) {
	value, err := strconv.ParseUint(raw, 10, 32)
	if err != nil {
		return 0, errInvalidHash
	}
	return uint32(value), nil
}
