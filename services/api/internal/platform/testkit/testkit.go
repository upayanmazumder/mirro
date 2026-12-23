// Package testkit gives integration tests a Postgres and Valkey pair.
//
// Start uses the pair named by MIRRO_TEST_POSTGRES_URL and MIRRO_TEST_VALKEY_URL when both are set.
// scripts/with-test-infra.sh starts one pair for every package under test.
// Without them, Start runs its own containers, so a bare go test still works.
package testkit

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/testcontainers/testcontainers-go"
	pg "github.com/testcontainers/testcontainers-go/modules/postgres"
	vk "github.com/testcontainers/testcontainers-go/modules/valkey"
	"github.com/valkey-io/valkey-go"

	"github.com/upayanmazumder/mirro/services/api/migrations"
)

const (
	postgresEnv = "MIRRO_TEST_POSTGRES_URL"
	valkeyEnv   = "MIRRO_TEST_VALKEY_URL"

	templateDatabase = "mirro_template"
	// One session lock orders template creation and cloning across test processes.
	templateLock = 7_204_221
	// with-test-infra.sh starts Valkey with 128 numbered databases. Database 0 holds the claims, so 127 test processes fit at once.
	valkeySlots = 127
)

type Suite struct {
	PostgresURL, ValkeyURL string
	postgres               *pg.PostgresContainer
	valkey                 *vk.ValkeyContainer
	pool                   *pgxpool.Pool
	slot                   *valkeySlot
	serial                 atomic.Uint64
}

// Start joins the shared pair from the environment, or starts containers only this suite uses.
func Start(ctx context.Context) (*Suite, error) {
	postgresURL, valkeyURL := os.Getenv(postgresEnv), os.Getenv(valkeyEnv)
	suite := &Suite{PostgresURL: postgresURL}
	if err := suite.open(ctx, valkeyURL); err != nil {
		_ = suite.Close(ctx)
		return nil, err
	}
	return suite, nil
}

func (s *Suite) open(ctx context.Context, sharedValkeyURL string) (err error) {
	if s.PostgresURL != "" && sharedValkeyURL != "" {
		s.slot, err = claimValkeySlot(ctx, sharedValkeyURL)
		if err != nil {
			return err
		}
		s.ValkeyURL = s.slot.url
	} else {
		s.postgres, err = pg.Run(ctx, "postgres:18.7-alpine", pg.WithDatabase("postgres"), pg.WithUsername("mirro"), pg.WithPassword("mirro"), pg.BasicWaitStrategies(),
			// Test data is disposable, so skip the durability work.
			testcontainers.WithCmdArgs("-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"))
		if err != nil {
			return err
		}
		s.PostgresURL, err = s.postgres.ConnectionString(ctx, "sslmode=disable")
		if err != nil {
			return err
		}
		s.valkey, err = vk.Run(ctx, "valkey/valkey:8.1.13-alpine")
		if err != nil {
			return err
		}
		s.ValkeyURL, err = s.valkey.ConnectionString(ctx)
		if err != nil {
			return err
		}
	}
	s.pool, err = pgxpool.New(ctx, s.PostgresURL)
	return err
}

// Database clones the migrated template into a database only this test sees.
func (s *Suite) Database(t *testing.T) string {
	t.Helper()
	name := fmt.Sprintf("t_%d_%d", os.Getpid(), s.serial.Add(1))
	identifier := pgx.Identifier{name}.Sanitize()
	if err := s.clone(t.Context(), identifier); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if _, err := s.pool.Exec(ctx, "DROP DATABASE "+identifier+" WITH (FORCE)"); err != nil {
			t.Error(err)
		}
	})
	return s.databaseURL(t, name)
}

func (s *Suite) databaseURL(t *testing.T, name string) string {
	t.Helper()
	parsed, err := url.Parse(s.PostgresURL)
	if err != nil {
		t.Fatal(err)
	}
	parsed.Path = "/" + name
	return parsed.String()
}

// clone creates the template when no process has yet, then copies it. The lock keeps another
// process from cloning a template that is half migrated.
func (s *Suite) clone(ctx context.Context, identifier string) (err error) {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	if _, err = conn.Exec(ctx, "SELECT pg_advisory_lock($1)", templateLock); err != nil {
		return err
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if _, unlockErr := conn.Exec(unlockCtx, "SELECT pg_advisory_unlock($1)", templateLock); unlockErr != nil {
			err = errors.Join(err, unlockErr)
		}
	}()
	var exists bool
	if err = conn.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)", templateDatabase).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if err = s.createTemplate(ctx, conn); err != nil {
			return err
		}
	}
	_, err = conn.Exec(ctx, "CREATE DATABASE "+identifier+" TEMPLATE "+templateDatabase)
	return err
}

func (s *Suite) createTemplate(ctx context.Context, conn *pgxpool.Conn) error {
	if _, err := conn.Exec(ctx, "CREATE DATABASE "+templateDatabase); err != nil {
		return err
	}
	parsed, err := url.Parse(s.PostgresURL)
	if err != nil {
		return err
	}
	parsed.Path = "/" + templateDatabase
	if err = migrations.Run(ctx, parsed.String(), false); err != nil {
		return err
	}
	// Postgres refuses to clone a database that still has a session.
	for {
		var sessions int
		if err = conn.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = $1", templateDatabase).Scan(&sessions); err != nil {
			return err
		}
		if sessions == 0 {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (s *Suite) Close(ctx context.Context) error {
	if s.pool != nil {
		s.pool.Close()
	}
	var errs []error
	if s.slot != nil {
		errs = append(errs, s.slot.release(ctx))
	}
	if s.valkey != nil {
		errs = append(errs, s.valkey.Terminate(ctx))
	}
	if s.postgres != nil {
		errs = append(errs, s.postgres.Terminate(ctx))
	}
	return errors.Join(errs...)
}

// valkeySlot is one numbered Valkey database that a test process owns while it runs.
type valkeySlot struct {
	url    string
	client valkey.Client
	claim  string
}

func claimValkeySlot(ctx context.Context, rawURL string) (*valkeySlot, error) {
	option, err := valkey.ParseURL(rawURL)
	if err != nil {
		return nil, err
	}
	client, err := valkey.NewClient(option)
	if err != nil {
		return nil, err
	}
	for slot := 1; slot <= valkeySlots; slot++ {
		claim := "mirro:test:slot:" + strconv.Itoa(slot)
		// The expiry frees the slot if a test process dies before it releases.
		err = client.Do(ctx, client.B().Set().Key(claim).Value(strconv.Itoa(os.Getpid())).Nx().Ex(time.Hour).Build()).Error()
		if valkey.IsValkeyNil(err) {
			continue
		}
		if err != nil {
			client.Close()
			return nil, err
		}
		parsed, err := url.Parse(rawURL)
		if err != nil {
			client.Close()
			return nil, err
		}
		parsed.Path = "/" + strconv.Itoa(slot)
		return &valkeySlot{url: parsed.String(), client: client, claim: claim}, nil
	}
	client.Close()
	return nil, fmt.Errorf("all %d valkey test databases are in use", valkeySlots)
}

func (s *valkeySlot) release(ctx context.Context) error {
	defer s.client.Close()
	option, err := valkey.ParseURL(s.url)
	if err != nil {
		return err
	}
	owner, err := valkey.NewClient(option)
	if err != nil {
		return err
	}
	defer owner.Close()
	// Leave the database empty for the next package that takes the slot.
	flushErr := owner.Do(ctx, owner.B().Flushdb().Build()).Error()
	return errors.Join(flushErr, s.client.Do(ctx, s.client.B().Del().Key(s.claim).Build()).Error())
}
