package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"
)

type ClaimedDelivery struct {
	ID             string
	Attempts       int
	AlertKind      string
	Payload        json.RawMessage
	AlertCreated   time.Time
	ChannelKind    string
	ChannelTarget  string
	ChannelEnabled bool
}

// ClaimDelivery takes a lease on a due delivery. Only one notifier can hold it; others get ErrNotFound.
// A lease that expires (crashed notifier) makes the delivery claimable again.
func (s *Store) ClaimDelivery(ctx context.Context, id string, lease time.Duration) (ClaimedDelivery, error) {
	var d ClaimedDelivery
	err := s.pool.QueryRow(ctx, `
		UPDATE deliveries d SET status = 'sending', attempts = d.attempts + 1, locked_until = now() + make_interval(secs => $2)
		FROM alerts a, channels c
		WHERE d.id = $1 AND a.id = d.alert_id AND c.id = d.channel_id
			AND ((d.status IN ('pending', 'failed') AND d.next_attempt_at <= now())
				OR (d.status = 'sending' AND d.locked_until < now()))
		RETURNING d.id, d.attempts, a.kind, a.payload, a.created_at, c.kind, c.target, c.enabled`,
		id, lease.Seconds()).
		Scan(&d.ID, &d.Attempts, &d.AlertKind, &d.Payload, &d.AlertCreated, &d.ChannelKind, &d.ChannelTarget, &d.ChannelEnabled)
	return d, notFound(err)
}

func (s *Store) MarkDeliverySent(ctx context.Context, id string) error {
	_, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'sent', sent_at = now(), locked_until = NULL, last_error = NULL
		WHERE id = $1 AND status = 'sending'`, id)
	return err
}

// MarkDeliveryFailed schedules a retry at retryAt, or gives up (status 'dead') when retryAt is nil.
func (s *Store) MarkDeliveryFailed(ctx context.Context, id, reason string, retryAt *time.Time) error {
	if len(reason) > 500 {
		reason = reason[:500]
	}
	if retryAt == nil {
		_, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'dead', locked_until = NULL, last_error = $2
			WHERE id = $1 AND status = 'sending'`, id, reason)
		return err
	}
	_, err := s.pool.Exec(ctx, `UPDATE deliveries SET status = 'failed', locked_until = NULL, last_error = $2, next_attempt_at = $3
		WHERE id = $1 AND status = 'sending'`, id, reason, *retryAt)
	return err
}

// DueDeliveries lists deliveries ready to (re)try: the safety net for lost queue messages and retries.
func (s *Store) DueDeliveries(ctx context.Context, limit int) ([]string, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id FROM deliveries
		WHERE (status IN ('pending', 'failed') AND next_attempt_at <= now())
			OR (status = 'sending' AND locked_until < now())
		ORDER BY next_attempt_at
		LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}
