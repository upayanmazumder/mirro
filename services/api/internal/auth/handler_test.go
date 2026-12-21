package auth

import (
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
)

func TestHandlerNilBodies(t *testing.T) {
	f := newFixture(t)
	if _, err := f.handler.Login(t.Context(), apigen.LoginRequestObject{}); !isCode(err, "validation_error") {
		t.Fatalf("login nil err=%v", err)
	}
	if _, err := f.handler.GetMe(t.Context(), apigen.GetMeRequestObject{}); !isCode(err, "unauthenticated") {
		t.Fatalf("me anonymous err=%v", err)
	}
}

func TestNewServiceRequiresKey(t *testing.T) {
	if _, err := NewService(config.Config{}, nil, nil); err == nil {
		t.Fatal("missing key accepted")
	}
}
