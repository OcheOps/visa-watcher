package notifications

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/store"
)

const (
	MaxAttempts = 8
	Lease       = 2 * time.Minute
)

// RetryDelay backs off 30s, 1m, 2m … capped at 1h.
func RetryDelay(attempt int) time.Duration {
	d := 30 * time.Second << max(0, attempt-1)
	if d > time.Hour || d <= 0 {
		return time.Hour
	}
	return d
}

type Dispatcher struct {
	Store    *store.Store
	Senders  map[string]Sender // channel kind -> sender; missing = not configured
	Log      *slog.Logger
	Location *time.Location
	Now      func() time.Time
}

// Process claims and sends one delivery. It is safe to call concurrently and repeatedly with the
// same ID: only the claimant sends, and a sent delivery can't be claimed again.
func (d *Dispatcher) Process(ctx context.Context, id string) error {
	claimed, err := d.Store.ClaimDelivery(ctx, id, Lease)
	if errors.Is(err, store.ErrNotFound) {
		return nil // already sent, not due, or claimed elsewhere
	}
	if err != nil {
		return err
	}
	log := d.Log.With("delivery_id", id, "channel", claimed.ChannelKind, "alert_kind", claimed.AlertKind, "attempt", claimed.Attempts)

	fail := func(reason string, permanent bool) error {
		var retryAt *time.Time
		if !permanent && claimed.Attempts < MaxAttempts {
			t := d.now().Add(RetryDelay(claimed.Attempts))
			retryAt = &t
		}
		result := "retry"
		if retryAt == nil {
			result = "dead"
		}
		obs.Deliveries.WithLabelValues(claimed.ChannelKind, result).Inc()
		log.Warn("delivery failed", "reason", reason, "result", result)
		return d.Store.MarkDeliveryFailed(ctx, id, reason, retryAt)
	}

	if !claimed.ChannelEnabled {
		return fail("channel disabled", true)
	}
	sender, ok := d.Senders[claimed.ChannelKind]
	if !ok {
		return fail(claimed.ChannelKind+" is not configured on this server", true)
	}
	msg, err := Format(claimed.AlertKind, claimed.Payload, d.Location)
	if err != nil {
		return fail(err.Error(), true)
	}

	sendCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := sender.Send(sendCtx, claimed.ChannelTarget, msg); err != nil {
		var perm PermanentError
		return fail(err.Error(), errors.As(err, &perm))
	}
	obs.Deliveries.WithLabelValues(claimed.ChannelKind, "sent").Inc()
	log.Info("delivery sent")
	return d.Store.MarkDeliverySent(ctx, id)
}

func (d *Dispatcher) now() time.Time {
	if d.Now != nil {
		return d.Now()
	}
	return time.Now()
}
