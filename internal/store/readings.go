package store

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/OcheOps/visa-watcher/internal/detection"
)

type ApplyReadingParams struct {
	UserID          string
	SessionID       string
	ClientReadingID string
	Provider        string
	Host            string
	URL             string
	Reading         detection.Reading
	ObservedAt      time.Time
	NextCheckAt     *time.Time
	Now             time.Time
	Location        *time.Location
}

type RaisedAlert struct {
	ID   string
	Kind detection.AlertKind
}

type ApplyResult struct {
	Duplicate   bool
	MonitorID   string
	Alerts      []RaisedAlert
	DeliveryIDs []string
}

// ApplyReading records one extension reading and raises alerts/deliveries in a single transaction.
// Retries with the same ClientReadingID are no-ops. A per-user advisory lock serialises readings
// from several tabs so the same slot can't be "new" twice.
func (s *Store) ApplyReading(ctx context.Context, p ApplyReadingParams) (ApplyResult, error) {
	var res ApplyResult
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, p.UserID); err != nil {
			return err
		}

		prev := detection.Prev{}
		var prevStatus string
		err := tx.QueryRow(ctx, `
			SELECT id, status, consecutive_failures FROM monitors
			WHERE session_id = $1 AND provider = $2 AND host = $3 FOR UPDATE`,
			p.SessionID, p.Provider, p.Host).Scan(&res.MonitorID, &prevStatus, &prev.ConsecutiveFailures)
		switch {
		case err == pgx.ErrNoRows:
			if err := tx.QueryRow(ctx, `
				INSERT INTO monitors (user_id, session_id, provider, host, url, status, checked_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
				p.UserID, p.SessionID, p.Provider, p.Host, p.URL, string(p.Reading.Status), p.ObservedAt).Scan(&res.MonitorID); err != nil {
				return err
			}
		case err != nil:
			return err
		default:
			prev.Exists = true
			prev.Status = detection.Status(prevStatus)
		}

		slots := p.Reading.Slots
		if slots == nil {
			slots = []detection.Slot{}
		}
		var readingID int64
		err = tx.QueryRow(ctx, `
			INSERT INTO readings (user_id, monitor_id, client_reading_id, status, detail, slots, observed_at)
			VALUES ($1, $2, $3, $4, NULLIF($5, ''), $6, $7)
			ON CONFLICT (monitor_id, client_reading_id) DO NOTHING
			RETURNING id`,
			p.UserID, res.MonitorID, p.ClientReadingID, string(p.Reading.Status), p.Reading.Detail, slots, p.ObservedAt).Scan(&readingID)
		if err == pgx.ErrNoRows {
			res.Duplicate = true
			return nil
		}
		if err != nil {
			return err
		}

		watches, err := enabledWatches(ctx, tx, p.UserID)
		if err != nil {
			return err
		}
		seen, err := seenFor(ctx, tx, p.UserID, slots)
		if err != nil {
			return err
		}

		out := detection.Evaluate(detection.Input{
			Prev: prev, Reading: p.Reading, Watches: watches, Seen: seen, Now: p.Now, Location: p.Location,
		})

		for _, u := range out.SeenUpdates {
			if _, err := tx.Exec(ctx, `
				INSERT INTO seen_slots (user_id, slot_key, first_seen, last_seen) VALUES ($1, $2, $3, $4)
				ON CONFLICT (user_id, slot_key) DO UPDATE SET first_seen = EXCLUDED.first_seen, last_seen = EXCLUDED.last_seen`,
				p.UserID, u.Key, u.FirstSeen, u.LastSeen); err != nil {
				return err
			}
		}

		if _, err := tx.Exec(ctx, `
			UPDATE monitors SET url = $2, status = $3, detail = NULLIF($4, ''), consecutive_failures = $5,
				checked_at = $6, next_check_at = $7
			WHERE id = $1`,
			res.MonitorID, p.URL, string(out.Status), p.Reading.Detail, out.ConsecutiveFailures, p.ObservedAt, p.NextCheckAt); err != nil {
			return err
		}

		for _, a := range out.Alerts {
			payload := a.Payload
			payload["provider"] = p.Provider
			payload["host"] = p.Host
			payload["url"] = p.URL
			dedup := fmt.Sprintf("%s:reading:%d", a.Kind, readingID)
			id, deliveries, err := raiseAlert(ctx, tx, p.UserID, res.MonitorID, a.Kind, dedup, payload)
			if err != nil {
				return err
			}
			if id != "" {
				res.Alerts = append(res.Alerts, RaisedAlert{ID: id, Kind: a.Kind})
				res.DeliveryIDs = append(res.DeliveryIDs, deliveries...)
			}
		}
		return nil
	})
	return res, err
}

// raiseAlert inserts an alert (idempotent on dedup key) and a pending delivery per enabled channel.
// Returns an empty id if the alert already existed.
func raiseAlert(ctx context.Context, tx pgx.Tx, userID, monitorID string, kind detection.AlertKind, dedup string, payload map[string]any) (string, []string, error) {
	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO alerts (user_id, monitor_id, kind, dedup_key, payload) VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (user_id, dedup_key) DO NOTHING RETURNING id`,
		userID, monitorID, string(kind), dedup, payload).Scan(&id)
	if err == pgx.ErrNoRows {
		return "", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	rows, err := tx.Query(ctx, `
		INSERT INTO deliveries (alert_id, channel_id)
		SELECT $1, id FROM channels WHERE user_id = $2 AND enabled
		RETURNING id`, id, userID)
	if err != nil {
		return "", nil, err
	}
	deliveries, err := pgx.CollectRows(rows, pgx.RowTo[string])
	return id, deliveries, err
}

func enabledWatches(ctx context.Context, q querier, userID string) ([]detection.Watch, error) {
	rows, err := q.Query(ctx, `
		SELECT label, provider, coalesce(centre, ''), coalesce(to_char(earliest, 'YYYY-MM-DD'), ''), coalesce(to_char(latest, 'YYYY-MM-DD'), '')
		FROM watchlists WHERE user_id = $1 AND enabled`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (detection.Watch, error) {
		w := detection.Watch{Enabled: true}
		err := r.Scan(&w.Label, &w.Provider, &w.Centre, &w.Earliest, &w.Latest)
		return w, err
	})
}

func seenFor(ctx context.Context, q querier, userID string, slots []detection.Slot) (map[string]detection.SeenSlot, error) {
	seen := map[string]detection.SeenSlot{}
	if len(slots) == 0 {
		return seen, nil
	}
	keys := make([]string, 0, len(slots))
	for _, s := range slots {
		keys = append(keys, s.Key())
	}
	rows, err := q.Query(ctx, `SELECT slot_key, first_seen, last_seen FROM seen_slots WHERE user_id = $1 AND slot_key = ANY($2)`, userID, keys)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var k string
		var v detection.SeenSlot
		if err := rows.Scan(&k, &v.FirstSeen, &v.LastSeen); err != nil {
			return nil, err
		}
		seen[k] = v
	}
	return seen, rows.Err()
}

type Monitor struct {
	ID                  string     `json:"id"`
	SessionID           string     `json:"session_id"`
	Provider            string     `json:"provider"`
	Host                string     `json:"host"`
	URL                 string     `json:"url"`
	Status              string     `json:"status"`
	Detail              *string    `json:"detail"`
	ConsecutiveFailures int        `json:"consecutive_failures"`
	CheckedAt           time.Time  `json:"checked_at"`
	NextCheckAt         *time.Time `json:"next_check_at"`
	Stale               bool       `json:"stale"`
}

func (s *Store) ListMonitors(ctx context.Context, userID string) ([]Monitor, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT m.id, m.session_id, m.provider, m.host, m.url, m.status, m.detail, m.consecutive_failures, m.checked_at, m.next_check_at,
			m.stale_alerted_at IS NOT NULL AND m.stale_alerted_at >= m.checked_at
		FROM monitors m JOIN sessions s ON s.id = m.session_id
		WHERE m.user_id = $1 AND s.revoked_at IS NULL
		ORDER BY m.checked_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Monitor, error) {
		var m Monitor
		err := r.Scan(&m.ID, &m.SessionID, &m.Provider, &m.Host, &m.URL, &m.Status, &m.Detail, &m.ConsecutiveFailures, &m.CheckedAt, &m.NextCheckAt, &m.Stale)
		return m, err
	})
}

type AlertRecord struct {
	ID         string          `json:"id"`
	MonitorID  *string         `json:"monitor_id"`
	Kind       string          `json:"kind"`
	Payload    json.RawMessage `json:"payload"`
	CreatedAt  time.Time       `json:"created_at"`
	Deliveries []DeliveryBrief `json:"deliveries"`
}

type DeliveryBrief struct {
	Channel string     `json:"channel"`
	Status  string     `json:"status"`
	SentAt  *time.Time `json:"sent_at"`
}

// ListAlerts returns the newest alerts first. `before` pages backwards by created_at.
func (s *Store) ListAlerts(ctx context.Context, userID string, limit int, before *time.Time) ([]AlertRecord, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT a.id, a.monitor_id, a.kind, a.payload, a.created_at,
			coalesce(json_agg(json_build_object('channel', c.kind, 'status', d.status, 'sent_at', d.sent_at))
				FILTER (WHERE d.id IS NOT NULL), '[]')
		FROM alerts a
		LEFT JOIN deliveries d ON d.alert_id = a.id
		LEFT JOIN channels c ON c.id = d.channel_id
		WHERE a.user_id = $1 AND ($3::timestamptz IS NULL OR a.created_at < $3)
		GROUP BY a.id
		ORDER BY a.created_at DESC
		LIMIT $2`, userID, limit, before)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (AlertRecord, error) {
		var a AlertRecord
		var deliveries []byte
		if err := r.Scan(&a.ID, &a.MonitorID, &a.Kind, &a.Payload, &a.CreatedAt, &deliveries); err != nil {
			return a, err
		}
		return a, json.Unmarshal(deliveries, &a.Deliveries)
	})
}
