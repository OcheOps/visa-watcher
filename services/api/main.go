// Command api serves the Visa Watcher REST API.
package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/OcheOps/visa-watcher/internal/config"
	"github.com/OcheOps/visa-watcher/internal/db"
	"github.com/OcheOps/visa-watcher/internal/httpapi"
	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/queue"
	"github.com/OcheOps/visa-watcher/internal/ratelimit"
	"github.com/OcheOps/visa-watcher/internal/store"
)

func main() {
	cfg, err := config.Load()
	log := obs.NewLogger(cfg.LogLevel, "api")
	if err != nil {
		log.Error("config", "err", err)
		os.Exit(1)
	}
	ctx, stop := obs.SignalContext()
	defer stop()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()
	if cfg.MigrateOnStart {
		if err := db.Migrate(ctx, pool); err != nil {
			log.Error("migrate", "err", err)
			os.Exit(1)
		}
		log.Info("migrations applied")
	}

	ropts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		log.Error("redis url", "err", err)
		os.Exit(1)
	}
	rdb := redis.NewClient(ropts)
	defer rdb.Close()

	srv := httpapi.New(store.New(pool), ratelimit.New(rdb, cfg.RedisPrefix), queue.New(rdb, cfg.RedisPrefix), log, httpapi.Options{
		TrustProxy:          cfg.TrustProxy,
		CORSOrigins:         cfg.CORSOrigins,
		Location:            cfg.Location,
		TelegramBotUsername: cfg.TelegramBotUsername,
	})

	go obs.ServeMetrics(ctx, cfg.MetricsAddr, log)

	httpSrv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		httpSrv.Shutdown(shutdownCtx) //nolint:errcheck
	}()
	log.Info("listening", "addr", cfg.HTTPAddr)
	if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("http", "err", err)
		os.Exit(1)
	}
}
