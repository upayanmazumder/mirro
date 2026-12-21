package auth

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"testing"

	"github.com/google/uuid"
	types "github.com/oapi-codegen/runtime/types"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

type recordingProvisioner struct {
	calls  int
	userID uuid.UUID
	name   string
	err    error
}

func (p *recordingProvisioner) Provision(_ context.Context, userID uuid.UUID, name string) error {
	p.calls++
	p.userID, p.name = userID, name
	return p.err
}

func TestSignupSucceedsWhenProvisioningFails(t *testing.T) {
	f := newFixture(t)
	provisioner := &recordingProvisioner{err: errors.New("sync unavailable")}
	var logs bytes.Buffer
	f.handler = NewHandler(f.service, provisioner, slog.New(slog.NewJSONHandler(&logs, nil)))
	response := f.signup(uniqueEmail("welcome-error"), "supersecret-password", "Ada Lovelace")
	if provisioner.calls != 1 || provisioner.userID != response.Body.User.Id || provisioner.name != "Ada Lovelace" {
		t.Fatalf("provisioner=%+v", provisioner)
	}
	if !bytes.Contains(logs.Bytes(), []byte(`"level":"ERROR"`)) || !bytes.Contains(logs.Bytes(), []byte("sync unavailable")) {
		t.Fatalf("missing provisioning error: %s", logs.String())
	}
	if _, err := f.service.Resolve(t.Context(), "Bearer "+response.Body.AccessToken); err != nil {
		t.Fatal(err)
	}
}

func TestGithubProvisionsOnlyNewAccounts(t *testing.T) {
	for _, existing := range []bool{false, true} {
		name := "new account"
		if existing {
			name = "linked email"
		}
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			email := uniqueEmail("github-welcome")
			if existing {
				_, err := f.service.Signup(t.Context(), apigen.SignupInput{Email: types.Email(email), Name: "Existing User", Password: "supersecret-password"}, RequestMeta{})
				if err != nil {
					t.Fatal(err)
				}
			}
			provisioner := &recordingProvisioner{err: errors.New("welcome unavailable")}
			var logs bytes.Buffer
			f.handler = NewHandler(f.service, provisioner, slog.New(slog.NewJSONHandler(&logs, nil)))
			fake := &fakeGithub{user: githubUser{ID: 4242, Login: "octocat", Name: "Octo Cat"}, emails: []githubEmail{{Email: email, Primary: true, Verified: true}}}
			f.enableGithub(fake.start(t))
			for range 2 {
				start := startGithub(t, f)
				response, err := completeGithub(t, f, "code", start.state, start.cookie)
				if err != nil {
					t.Fatal(err)
				}
				if response.Code != 302 {
					t.Fatalf("callback status=%d", response.Code)
				}
			}
			want := 1
			if existing {
				want = 0
			}
			if provisioner.calls != want {
				t.Fatalf("provisions=%d want=%d", provisioner.calls, want)
			}
		})
	}
}
