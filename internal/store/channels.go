package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type Channel struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"`
	Target    string    `json:"target"`
	Enabled   bool      `json:"enabled"`
	CreatedAt time.Time `json:"created_at"`
}

func (s *Store) ListChannels(ctx context.Context, userID string) ([]Channel, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, kind, target, enabled, created_at FROM channels WHERE user_id = $1 ORDER BY kind`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Channel, error) {
		var c Channel
		err := r.Scan(&c.ID, &c.Kind, &c.Target, &c.Enabled, &c.CreatedAt)
		return c, err
	})
}

func (s *Store) SetChannelEnabled(ctx context.Context, userID, id string, enabled bool) (Channel, error) {
	var c Channel
	err := s.pool.QueryRow(ctx, `UPDATE channels SET enabled = $3 WHERE id = $1 AND user_id = $2
		RETURNING id, kind, target, enabled, created_at`, id, userID, enabled).
		Scan(&c.ID, &c.Kind, &c.Target, &c.Enabled, &c.CreatedAt)
	return c, notFound(err)
}

func (s *Store) DeleteChannel(ctx context.Context, userID, id string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM channels WHERE id = $1 AND user_id = $2`, id, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) CreateTelegramLinkCode(ctx context.Context, userID, code string, ttl time.Duration) (time.Time, error) {
	var exp time.Time
	err := s.pool.QueryRow(ctx, `INSERT INTO telegram_link_codes (code, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))
		RETURNING expires_at`, code, userID, ttl.Seconds()).Scan(&exp)
	return exp, err
}

// LinkTelegram consumes a link code and points the user's Telegram channel at chatID.
// Returns ErrNotFound for unknown or expired codes.
func (s *Store) LinkTelegram(ctx context.Context, code, chatID string) (userID string, err error) {
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `DELETE FROM telegram_link_codes WHERE code = $1 AND expires_at > now() RETURNING user_id`, code).
			Scan(&userID); err != nil {
			return notFound(err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO channels (user_id, kind, target) VALUES ($1, 'telegram', $2)
			ON CONFLICT (user_id, kind) DO UPDATE SET target = EXCLUDED.target, enabled = true`, userID, chatID); err != nil {
			return err
		}
		return audit(ctx, tx, &userID, "channel.telegram.link", nil, "")
	})
	return userID, err
}
