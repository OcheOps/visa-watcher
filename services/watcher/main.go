// Command watcher runs scheduled jobs: flagging extensions that stopped reporting, and data retention.
package main

import (
	"context"
	"log/slog"
	"os"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/OcheOps/visa-watcher/internal/config"
	"github.com/OcheOps/visa-watcher/internal/db"
	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/queue"
	"github.com/OcheOps/visa-watcher/internal/store"
)

const (
	staleEvery   = time.Minute
	cleanupEvery = time.Hour
)

func main() {
	cfg, err := config.Load()
	log := obs.NewLogger(cfg.LogLevel, "watcher")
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
	ropts, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		log.Error("redis url", "err", err)
		os.Exit(1)
	}
	rdb := redis.NewClient(ropts)
	defer rdb.Close()

	st := store.New(pool)
	q := queue.New(rdb, cfg.RedisPrefix)
	go obs.ServeMetrics(ctx, cfg.MetricsAddr, log)

	log.Info("started", "stale_grace", cfg.StaleGrace.String())
	staleTick := time.NewTicker(staleEvery)
	cleanupTick := time.NewTicker(cleanupEvery)
	defer staleTick.Stop()
	defer cleanupTick.Stop()

	sweepStale(ctx, st, q, cfg, log)
	cleanup(ctx, st, cfg, log)
	for {
		select {
		case <-ctx.Done():
			log.Info("stopping")
			return
		case <-staleTick.C:
			sweepStale(ctx, st, q, cfg, log)
		case <-cleanupTick.C:
			cleanup(ctx, st, cfg, log)
		}
	}
}

func sweepStale(ctx context.Context, st *store.Store, q *queue.Queue, cfg config.Config, log *slog.Logger) {
	alerts, deliveries, err := st.RaiseStaleAlerts(ctx, cfg.StaleGrace, 200)
	if err != nil {
		log.Error("stale sweep", "err", err)
	}
	if len(alerts) > 0 {
		obs.StaleMonitors.Add(float64(len(alerts)))
		obs.Alerts.WithLabelValues("monitor_stale").Add(float64(len(alerts)))
		log.Info("stale monitors flagged", "count", len(alerts))
	}
	if len(deliveries) > 0 {
		if err := q.Enqueue(ctx, deliveries...); err != nil {
			log.Warn("enqueue", "err", err)
		}
	}
}

func cleanup(ctx context.Context, st *store.Store, cfg config.Config, log *slog.Logger) {
	r, err := st.Cleanup(ctx, cfg.ReadingRetention)
	if err != nil {
		log.Error("cleanup", "err", err)
		return
	}
	log.Info("cleanup", "readings", r.Readings, "link_codes", r.LinkCodes, "sessions", r.Sessions)
}
