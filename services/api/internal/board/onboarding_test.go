package board_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"io"
	"log/slog"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/onboarding"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
)

func TestSignupProvisionsWelcomeOnce(t *testing.T) {
	f := newApp(t)
	cache, err := valkey.Open(suite.ValkeyURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(cache.Close)
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	service, err := auth.NewService(config.Config{AccessTokenKey: key, AccessTokenTTL: time.Minute, RefreshTokenTTL: time.Hour}, auth.NewStore(f.pool), ratelimit.New(cache.Client))
	if err != nil {
		t.Fatal(err)
	}
	codec := pagination.NewCodec("onboarding-test")
	provisioner := onboarding.NewProvisioner(workspace.NewService(f.pool, codec), board.NewService(f.pool, codec, f.applier))
	handler := auth.NewHandler(service, provisioner, slog.New(slog.NewTextHandler(io.Discard, nil)))
	input := apigen.SignupInput{Email: types.Email("welcome@example.com"), Name: "  Ada Lovelace  ", Password: "supersecret-password"}
	keyID := uuid.New()
	request := apigen.SignupRequestObject{Body: &input, Params: apigen.SignupParams{IdempotencyKey: &keyID}}
	ctx := auth.WithRequest(t.Context(), httptest.NewRequest("POST", "/api/auth/signup", nil))
	for range 2 {
		response, signupErr := handler.Signup(ctx, request)
		if signupErr != nil {
			t.Fatal(signupErr)
		}
		recorder := httptest.NewRecorder()
		if signupErr = response.VisitSignupResponse(recorder); signupErr != nil {
			t.Fatal(signupErr)
		}
		if recorder.Code != 201 {
			t.Fatalf("status=%d", recorder.Code)
		}
	}
	var workspaces, boards int
	var workspaceName, boardName, template string
	err = f.pool.QueryRow(t.Context(), `SELECT count(*) FROM workspaces`).Scan(&workspaces)
	if err != nil {
		t.Fatal(err)
	}
	err = f.pool.QueryRow(t.Context(), `SELECT count(*) FROM boards`).Scan(&boards)
	if err != nil {
		t.Fatal(err)
	}
	err = f.pool.QueryRow(t.Context(), `SELECT w.name, b.name, b.template FROM workspaces w JOIN boards b ON b.workspace_id=w.id`).Scan(&workspaceName, &boardName, &template)
	if err != nil {
		t.Fatal(err)
	}
	if workspaces != 1 || boards != 1 || workspaceName != "Ada's workspace" || boardName != "Welcome to Mirro" || template != "welcome" {
		t.Fatalf("workspaces=%d boards=%d names=%q/%q template=%q", workspaces, boards, workspaceName, boardName, template)
	}
	if len(f.applier.calls) != 1 {
		t.Fatalf("applies=%d", len(f.applier.calls))
	}
	call := f.applier.calls[0]
	if len(call.mutations) != 9 || call.origin != "template" {
		t.Fatalf("welcome apply=%+v", call)
	}
	texts := map[string]bool{}
	for _, mutation := range call.mutations {
		texts[mutation.GetCreate().Text] = true
	}
	if !texts["Start here"] || !texts["Press Ctrl+K to find anything."] || !texts["Double-click a note to edit it."] {
		t.Fatalf("welcome text=%v", texts)
	}
}
