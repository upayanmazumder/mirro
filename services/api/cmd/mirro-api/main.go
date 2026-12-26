package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/upayanmazumder/mirro/services/api/internal/aijob"
	"github.com/upayanmazumder/mirro/services/api/internal/auth"
	"github.com/upayanmazumder/mirro/services/api/internal/authz"
	"github.com/upayanmazumder/mirro/services/api/internal/board"
	"github.com/upayanmazumder/mirro/services/api/internal/comment"
	"github.com/upayanmazumder/mirro/services/api/internal/eval"
	"github.com/upayanmazumder/mirro/services/api/internal/httpapi"
	"github.com/upayanmazumder/mirro/services/api/internal/member"
	"github.com/upayanmazumder/mirro/services/api/internal/notification"
	"github.com/upayanmazumder/mirro/services/api/internal/object"
	"github.com/upayanmazumder/mirro/services/api/internal/onboarding"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/config"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/health"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/httpserver"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/obs"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/pagination"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/postgres"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/ratelimit"
	"github.com/upayanmazumder/mirro/services/api/internal/platform/valkey"
	"github.com/upayanmazumder/mirro/services/api/internal/push"
	"github.com/upayanmazumder/mirro/services/api/internal/realtime"
	"github.com/upayanmazumder/mirro/services/api/internal/sharelink"
	"github.com/upayanmazumder/mirro/services/api/internal/syncclient"
	"github.com/upayanmazumder/mirro/services/api/internal/version"
	"github.com/upayanmazumder/mirro/services/api/internal/workspace"
	"github.com/upayanmazumder/mirro/services/api/migrations"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("api stopped", slog.Any("error", err))
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return errors.New("usage: mirro-api serve [--migrate] | migrate [--down] | seed | healthcheck")
	}
	if args[0] == "healthcheck" {
		return checkLiveness(ctx)
	}
	cfg, err := config.Load(config.Environ())
	if err != nil {
		return err
	}
	telemetry, err := obs.New(ctx, os.Stdout, cfg.LogLevel, cfg.OTLPEndpoint)
	if err != nil {
		return err
	}
	defer func() {
		shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if err := telemetry.Shutdown(shutdownCtx); err != nil {
			telemetry.Logger.Error("stop telemetry", slog.Any("error", err))
		}
	}()
	flags := flag.NewFlagSet(args[0], flag.ContinueOnError)
	switch args[0] {
	case "migrate":
		down := flags.Bool("down", false, "Revert the last migration")
		if err = flags.Parse(args[1:]); err != nil {
			return err
		}
		return migrations.Run(ctx, cfg.DatabaseURL, *down)
	case "seed":
		if len(args) != 1 {
			return errors.New("seed takes no arguments")
		}
		if !cfg.SeedDemo {
			return nil
		}
		pool, err := postgres.Open(ctx, cfg.DatabaseURL)
		if err != nil {
			return err
		}
		defer pool.Close()
		return seed(ctx, telemetry.Logger, []seeder{
			func(ctx context.Context) error {
				return workspace.SeedDemo(ctx, pool, cfg.DemoPassword, syncclient.New(cfg.SyncGRPCAddr))
			},
		})
	case "serve":
		migrate := flags.Bool("migrate", false, "Migrate before listening")
		if err = flags.Parse(args[1:]); err != nil {
			return err
		}
		if *migrate {
			if err = migrations.Run(ctx, cfg.DatabaseURL, false); err != nil {
				return err
			}
		}
		return serve(ctx, cfg, telemetry)
	default:
		return fmt.Errorf("unknown subcommand %q", args[0])
	}
}

func serve(ctx context.Context, cfg config.Config, telemetry *obs.Telemetry) error {
	pool, err := postgres.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	cache, err := valkey.Open(cfg.ValkeyURL)
	if err != nil {
		return err
	}
	defer cache.Close()
	syncHealth, err := health.NewGRPC(cfg.SyncGRPCAddr)
	if err != nil {
		return err
	}
	defer func() { _ = syncHealth.Close() }()
	authService, err := auth.NewService(cfg, auth.NewStore(pool), ratelimit.New(cache.Client))
	if err != nil {
		return err
	}
	authorizer := authz.New(pool)
	codec := pagination.NewCodec(cfg.CursorKey)
	memberService := member.NewService(pool, codec)
	workspaceService := workspace.NewService(pool, codec)
	syncClient := syncclient.New(cfg.SyncGRPCAddr)
	boardService := board.NewService(pool, codec, syncClient)
	shareLinkService := sharelink.NewService(pool, codec)
	commentService := comment.NewService(pool, codec)
	notificationService := notification.NewService(pool, codec)
	versionService := version.NewService(pool, codec, syncClient)
	evalService := eval.NewService(pool, ratelimit.New(cache.Client), cfg.EvalHooksEnabled)
	aiService := aijob.NewService(pool, codec, ratelimit.New(cache.Client), syncClient, commentService)
	aiUserID, err := aiService.EnsureAuthor(ctx)
	if err != nil {
		return err
	}
	pushSender, err := push.NewSender(pool, telemetry.Logger, cfg.VAPIDKey, cfg.PublicURL, nil)
	if err != nil {
		return err
	}
	startBackground(ctx, pool, cache, telemetry.Logger, telemetry.AppMetrics, pushSender)
	handler, err := httpapi.New(cfg, httpapi.Dependencies{
		Postgres:     pool,
		Valkey:       cache,
		Sync:         syncHealth,
		Auth:         auth.NewHandler(authService, onboarding.NewProvisioner(workspaceService, boardService), telemetry.Logger),
		Workspace:    workspace.NewHandler(workspaceService, memberService, authorizer),
		Board:        board.NewHandler(boardService, memberService, authorizer),
		ShareLink:    sharelink.NewHandler(shareLinkService, authorizer),
		Version:      version.NewHandler(versionService, authorizer),
		Object:       object.NewHandler(authorizer, syncClient),
		Realtime:     realtime.NewHandler(pool, authorizer, cfg.RealtimeTicketSecret),
		Eval:         eval.NewHandler(evalService),
		Comment:      comment.NewHandler(commentService, authorizer),
		Notification: notification.NewHandler(notificationService),
		Push:         push.NewHandler(push.NewService(pool, pushSender)),
		AIJob:        aijob.NewHandler(aiService, authorizer),
		AIUserID:     aiUserID,
		Database:     pool,
		Metrics:      telemetry.AppMetrics,
	}, telemetry.Logger)
	if err != nil {
		return err
	}
	metrics := http.NewServeMux()
	metrics.Handle("GET /metrics", telemetry.Metrics)
	workerHandler := aijob.NewWorkerHandler(aiService, aiUserID)
	internal, err := httpapi.Internal(telemetry.Logger, cfg.InternalToken, httpapi.InternalDependencies{AIWorker: workerHandler, Threads: workerHandler})
	if err != nil {
		return err
	}
	return httpserver.Run(ctx, httpserver.New(cfg.HTTPAddr, handler), httpserver.New(cfg.InternalAddr, internal), httpserver.New(cfg.MetricsAddr, metrics))
}

func checkLiveness(ctx context.Context) error {
	addr, err := config.HTTPAddr(config.Environ())
	if err != nil {
		return err
	}
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+net.JoinHostPort(host, port)+"/api/health/live", nil)
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: 2 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("liveness: HTTP %d", response.StatusCode)
	}
	return nil
}
