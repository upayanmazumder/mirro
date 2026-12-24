package auth

import "testing"

func TestPasswordHashRoundTrip(t *testing.T) {
	encoded, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	ok, err := VerifyPassword("correct horse battery staple", encoded)
	if err != nil || !ok {
		t.Fatalf("verify ok=%v err=%v", ok, err)
	}
	ok, err = VerifyPassword("wrong password", encoded)
	if err != nil || ok {
		t.Fatalf("wrong verify ok=%v err=%v", ok, err)
	}
	other, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if other == encoded {
		t.Fatal("password hash reused salt")
	}
}

// previousCodeHash came from the hand-written HashPassword that the argon2id library replaced.
const previousCodeHash = "$argon2id$v=19$m=65536,t=3,p=2$2TztzwCM1g8BhTRHVtG27g$d3eeDEu6y7PGj+Dh0e0QK4ZVSDRlQjG0fgfI7LUBc/g"

func TestVerifyPasswordAcceptsHashFromPreviousCode(t *testing.T) {
	ok, err := VerifyPassword("correct horse battery staple", previousCodeHash)
	if err != nil || !ok {
		t.Fatalf("verify ok=%v err=%v", ok, err)
	}
	ok, err = VerifyPassword("wrong password", previousCodeHash)
	if err != nil || ok {
		t.Fatalf("wrong verify ok=%v err=%v", ok, err)
	}
}

func TestVerifyPasswordRejectsMalformedHash(t *testing.T) {
	for _, encoded := range []string{
		"",
		"not-a-hash",
		"$argon2i$v=19$m=65536,t=3,p=2$c2FsdA$aGFzaA",
		"$argon2id$v=18$m=65536,t=3,p=2$c2FsdA$aGFzaA",
		"$argon2id$x=19$m=65536,t=3,p=2$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=bad,t=3,p=2$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=65536,t=bad,p=2$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=65536,t=3,p=bad$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=65536,t=3,p=2$not base64$aGFzaA",
		"$argon2id$v=19$m=65536,t=3,p=2$c2FsdA$not base64",
		"$argon2id$v=19$m=65536,t=3,p=300$c2FsdA$aGFzaA",
		"$argon2id$v=19$m=65536,t=3$c2FsdA$aGFzaA",
	} {
		if ok, err := VerifyPassword("password", encoded); err == nil || ok {
			t.Errorf("encoded %q ok=%v err=%v", encoded, ok, err)
		}
	}
}
