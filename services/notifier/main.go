// Command notifier delivers alerts over email and Telegram, and links Telegram chats to accounts.
package main

import (
	"context"
	"log/slog"
	"os"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/OcheOps/visa-watcher/internal/auth"
	"github.com/OcheOps/visa-watcher/internal/config"
	"github.com/OcheOps/visa-watcher/internal/db"
	"github.com/OcheOps/visa-watcher/internal/notifications"
	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/queue"
	"github.com/OcheOps/visa-watcher/internal/store"
)

const sweepEvery = 15 * time.Second

func main() {
	cfg, err := config.Load()
	log := obs.NewLogger(cfg.LogLevel, "notifier")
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
	senders := map[string]notifications.Sender{}
	if cfg.SMTPHost != "" {
		senders["email"] = &notifications.EmailSender{
			Host: cfg.SMTPHost, Port: cfg.SMTPPort, Username: cfg.SMTPUsername, Password: cfg.SMTPPassword, From: cfg.EmailFrom,
		}
	}
	var bot *notifications.Telegram
	if cfg.TelegramBotToken != "" {
		bot = &notifications.Telegram{Token: cfg.TelegramBotToken, APIBase: cfg.TelegramAPIBase}
		senders["telegram"] = bot
	}
	channels := make([]string, 0, len(senders))
	for k := range senders {
		channels = append(channels, k)
	}
	log.Info("started", "channels", channels)

	d := &notifications.Dispatcher{Store: st, Senders: senders, Log: log, Location: cfg.Location}
	q := queue.New(rdb, cfg.RedisPrefix)

	go obs.ServeMetrics(ctx, cfg.MetricsAddr, log)

	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); consume(ctx, q, d, log) }()
	go func() { defer wg.Done(); sweep(ctx, st, d, log) }()
	if bot != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			(&notifications.TelegramLinker{Bot: bot, Store: st, Log: log}).Run(ctx)
		}()
	}
	wg.Wait()
	log.Info("stopped")
}

// consume handles deliveries as soon as the API enqueues them.
func consume(ctx context.Context, q *queue.Queue, d *notifications.Dispatcher, log *slog.Logger) {
	consumer := "notifier-" + auth.RandomString(6)
	for ctx.Err() == nil {
		if err := q.EnsureGroup(ctx); err != nil {
			log.Warn("queue group", "err", err)
			wait(ctx, 5*time.Second)
			continue
		}
		msgs, err := q.Read(ctx, consumer, 20, 5*time.Second)
		if err != nil {
			if ctx.Err() == nil {
				log.Warn("queue read", "err", err)
				wait(ctx, 5*time.Second)
			}
			continue
		}
		var acks []string
		for _, m := range msgs {
			if err := d.Process(ctx, m.DeliveryID); err != nil {
				// Leave it to the sweep; acking avoids poison messages piling up in the PEL.
				log.Error("process delivery", "delivery_id", m.DeliveryID, "err", err)
			}
			acks = append(acks, m.ID)
		}
		if err := q.Ack(context.Background(), acks...); err != nil {
			log.Warn("queue ack", "err", err)
		}
	}
}

// sweep is the safety net: retries, lost queue messages, expired leases.
func sweep(ctx context.Context, st *store.Store, d *notifications.Dispatcher, log *slog.Logger) {
	t := time.NewTicker(sweepEvery)
	defer t.Stop()
	for {
		ids, err := st.DueDeliveries(ctx, 100)
		if err != nil && ctx.Err() == nil {
			log.Error("due deliveries", "err", err)
		}
		for _, id := range ids {
			if err := d.Process(ctx, id); err != nil && ctx.Err() == nil {
				log.Error("process delivery", "delivery_id", id, "err", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func wait(ctx context.Context, dur time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(dur):
	}
}
