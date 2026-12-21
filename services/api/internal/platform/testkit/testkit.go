package testkit

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	pg "github.com/testcontainers/testcontainers-go/modules/postgres"
	vk "github.com/testcontainers/testcontainers-go/modules/valkey"

	"github.com/upayanmazumder/mirro/services/api/migrations"
)

type Suite struct {
	PostgresURL, ValkeyURL string
	postgres               *pg.PostgresContainer
	valkey                 *vk.ValkeyContainer
	pool                   *pgxpool.Pool
	serial                 atomic.Uint64
}

func Start(ctx context.Context) (*Suite, error) {
	suite := &Suite{}
	postgres, err := pg.Run(ctx, "postgres:18.7-alpine", pg.WithDatabase("postgres"), pg.WithUsername("mirro"), pg.WithPassword("mirro"), pg.BasicWaitStrategies())
	if err != nil {
		return nil, err
	}
	suite.postgres = postgres
	defer func() {
		if err != nil {
			_ = suite.Close(ctx)
		}
	}()
	suite.PostgresURL, err = postgres.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		return nil, err
	}
	suite.pool, err = pgxpool.New(ctx, suite.PostgresURL)
	if err != nil {
		return nil, err
	}
	if _, err = suite.pool.Exec(ctx, "CREATE DATABASE mirro_template"); err != nil {
		return nil, err
	}
	parsed, err := url.Parse(suite.PostgresURL)
	if err != nil {
		return nil, err
	}
	parsed.Path = "/mirro_template"
	if err = migrations.Run(ctx, parsed.String(), false); err != nil {
		return nil, err
	}
	suite.valkey, err = vk.Run(ctx, "valkey/valkey:8.1.13-alpine")
	if err != nil {
		return nil, err
	}
	suite.ValkeyURL, err = suite.valkey.ConnectionString(ctx)
	if err != nil {
		return nil, err
	}
	return suite, nil
}

func (s *Suite) Database(t *testing.T) string {
	t.Helper()
	name := fmt.Sprintf("t_%d", s.serial.Add(1))
	identifier := pgx.Identifier{name}.Sanitize()
	if _, err := s.pool.Exec(t.Context(), "CREATE DATABASE "+identifier+" TEMPLATE mirro_template"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(t.Context()), 10*time.Second)
		defer cancel()
		if _, err := s.pool.Exec(ctx, "DROP DATABASE "+identifier+" WITH (FORCE)"); err != nil {
			t.Error(err)
		}
	})
	parsed, err := url.Parse(s.PostgresURL)
	if err != nil {
		t.Fatal(err)
	}
	parsed.Path = "/" + name
	return parsed.String()
}

func (s *Suite) Close(ctx context.Context) error {
	if s.pool != nil {
		s.pool.Close()
	}
	var errs []error
	if s.valkey != nil {
		errs = append(errs, s.valkey.Terminate(ctx))
	}
	if s.postgres != nil {
		errs = append(errs, s.postgres.Terminate(ctx))
	}
	return errors.Join(errs...)
}
