// Package auth handles password hashing and opaque bearer tokens.
// Tokens are random strings handed to the client once; only their SHA-256 is stored.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"

	"golang.org/x/crypto/bcrypt"
)

const bcryptCost = 12

// MinPasswordLen / MaxPasswordLen bound accepted passwords. bcrypt ignores bytes past 72.
const (
	MinPasswordLen = 10
	MaxPasswordLen = 72
)

var ErrBadPassword = errors.New("password must be between 10 and 72 characters")

func HashPassword(pw string) (string, error) {
	if len(pw) < MinPasswordLen || len(pw) > MaxPasswordLen {
		return "", ErrBadPassword
	}
	h, err := bcrypt.GenerateFromPassword([]byte(pw), bcryptCost)
	return string(h), err
}

func CheckPassword(hash, pw string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)) == nil
}

// dummyHash lets login spend the same time whether or not the email exists.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("timing-equaliser-password"), bcryptCost)

func CheckPasswordOrDummy(hash *string, pw string) bool {
	if hash == nil {
		bcrypt.CompareHashAndPassword(dummyHash, []byte(pw)) //nolint:errcheck
		return false
	}
	return CheckPassword(*hash, pw)
}

func RandomString(nBytes int) string {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand never fails on supported platforms
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// NewToken returns a bearer token for the client and the hash to store.
func NewToken() (token string, hash []byte) {
	token = "vw_" + RandomString(32)
	return token, HashToken(token)
}

func HashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
