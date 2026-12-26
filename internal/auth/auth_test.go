package auth

import (
	"bytes"
	"strings"
	"testing"
)

func TestPasswordRoundTrip(t *testing.T) {
	h, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !CheckPassword(h, "correct horse battery") || CheckPassword(h, "wrong password!") {
		t.Fatal("password check mismatch")
	}
	if CheckPasswordOrDummy(nil, "anything at all") {
		t.Fatal("missing user must never authenticate")
	}
}

func TestPasswordLength(t *testing.T) {
	if _, err := HashPassword("short"); err != ErrBadPassword {
		t.Fatal("short password accepted")
	}
	if _, err := HashPassword(strings.Repeat("a", 73)); err != ErrBadPassword {
		t.Fatal("over-long password accepted")
	}
}

func TestTokens(t *testing.T) {
	a, ha := NewToken()
	b, _ := NewToken()
	if a == b || !strings.HasPrefix(a, "vw_") || len(a) < 40 {
		t.Fatalf("weak token %q", a)
	}
	if !bytes.Equal(ha, HashToken(a)) {
		t.Fatal("hash not stable")
	}
}
