package store

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/OcheOps/visa-watcher/internal/detection"
)

// RaiseStaleAlerts flags monitors whose extension should have reported by now but hasn't —
// usually the browser was closed or the laptop slept. Monitors paused on purpose (login page,
// CAPTCHA, auto-refresh off) have next_check_at NULL or a non-refreshable status and are skipped.
// Each silence is reported once (until the monitor reports again).
func (s *Store) RaiseStaleAlerts(ctx context.Context, grace time.Duration, limit int) ([]RaisedAlert, []string, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT m.id FROM monitors m JOIN sessions s ON s.id = m.session_id
		WHERE m.next_check_at < now() - make_interval(secs => $1)
			AND m.status IN ('slots', 'no_slots', 'maybe_available', 'error')
			AND (m.stale_alerted_at IS NULL OR m.stale_alerted_at < m.checked_at)
			AND s.revoked_at IS NULL AND s.expires_at > now()
		ORDER BY m.next_check_at
		LIMIT $2`, grace.Seconds(), limit)
	if err != nil {
		return nil, nil, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, nil, err
	}

	var alerts []RaisedAlert
	var deliveries []string
	for _, id := range ids {
		err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			var userID, provider, host, url string
			var checkedAt time.Time
			// Re-check under lock: a reading may have arrived since the scan.
			err := tx.QueryRow(ctx, `
				SELECT user_id, provider, host, url, checked_at FROM monitors
				WHERE id = $1 AND next_check_at < now() - make_interval(secs => $2)
					AND (stale_alerted_at IS NULL OR stale_alerted_at < checked_at)
				FOR UPDATE`, id, grace.Seconds()).Scan(&userID, &provider, &host, &url, &checkedAt)
			if err == pgx.ErrNoRows {
				return nil
			}
			if err != nil {
				return err
			}
			payload := map[string]any{"provider": provider, "host": host, "url": url, "last_checked_at": checkedAt.UTC().Format(time.RFC3339)}
			dedup := fmt.Sprintf("%s:%s:%d", detection.AlertMonitorStale, id, checkedAt.Unix())
			alertID, ds, err := raiseAlert(ctx, tx, userID, id, detection.AlertMonitorStale, dedup, payload)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `UPDATE monitors SET stale_alerted_at = now() WHERE id = $1`, id); err != nil {
				return err
			}
			if alertID != "" {
				alerts = append(alerts, RaisedAlert{ID: alertID, Kind: detection.AlertMonitorStale})
				deliveries = append(deliveries, ds...)
			}
			return nil
		})
		if err != nil {
			return alerts, deliveries, err
		}
	}
	return alerts, deliveries, nil
}

type CleanupResult struct {
	Readings, LinkCodes, Sessions int64
}

// Cleanup deletes old readings, expired Telegram link codes and long-dead sessions.
func (s *Store) Cleanup(ctx context.Context, readingRetention time.Duration) (CleanupResult, error) {
	var r CleanupResult
	tag, err := s.pool.Exec(ctx, `DELETE FROM readings WHERE received_at < now() - make_interval(secs => $1)`, readingRetention.Seconds())
	if err != nil {
		return r, err
	}
	r.Readings = tag.RowsAffected()
	if tag, err = s.pool.Exec(ctx, `DELETE FROM telegram_link_codes WHERE expires_at < now()`); err != nil {
		return r, err
	}
	r.LinkCodes = tag.RowsAffected()
	if tag, err = s.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at < now() - interval '7 days' OR revoked_at < now() - interval '7 days'`); err != nil {
		return r, err
	}
	r.Sessions = tag.RowsAffected()
	return r, nil
}
