package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type Watchlist struct {
	ID        string    `json:"id"`
	Label     string    `json:"label"`
	Provider  string    `json:"provider"`
	Centre    *string   `json:"centre"`
	Earliest  *string   `json:"earliest"`
	Latest    *string   `json:"latest"`
	Enabled   bool      `json:"enabled"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

const watchlistCols = `id, label, provider, centre, to_char(earliest, 'YYYY-MM-DD'), to_char(latest, 'YYYY-MM-DD'), enabled, created_at, updated_at`

func scanWatchlist(r pgx.Row) (Watchlist, error) {
	var w Watchlist
	err := r.Scan(&w.ID, &w.Label, &w.Provider, &w.Centre, &w.Earliest, &w.Latest, &w.Enabled, &w.CreatedAt, &w.UpdatedAt)
	return w, err
}

func (s *Store) ListWatchlists(ctx context.Context, userID string) ([]Watchlist, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+watchlistCols+` FROM watchlists WHERE user_id = $1 ORDER BY created_at`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Watchlist, error) { return scanWatchlist(r) })
}

type WatchlistInput struct {
	Label    string
	Provider string
	Centre   *string
	Earliest *string
	Latest   *string
	Enabled  bool
}

func (s *Store) CreateWatchlist(ctx context.Context, userID string, in WatchlistInput) (Watchlist, error) {
	return scanWatchlist(s.pool.QueryRow(ctx, `
		INSERT INTO watchlists (user_id, label, provider, centre, earliest, latest, enabled)
		VALUES ($1, $2, $3, $4, $5::date, $6::date, $7)
		RETURNING `+watchlistCols,
		userID, in.Label, in.Provider, in.Centre, in.Earliest, in.Latest, in.Enabled))
}

func (s *Store) ReplaceWatchlist(ctx context.Context, userID, id string, in WatchlistInput) (Watchlist, error) {
	w, err := scanWatchlist(s.pool.QueryRow(ctx, `
		UPDATE watchlists SET label = $3, provider = $4, centre = $5, earliest = $6::date, latest = $7::date, enabled = $8, updated_at = now()
		WHERE id = $1 AND user_id = $2
		RETURNING `+watchlistCols,
		id, userID, in.Label, in.Provider, in.Centre, in.Earliest, in.Latest, in.Enabled))
	return w, notFound(err)
}

func (s *Store) GetWatchlist(ctx context.Context, userID, id string) (Watchlist, error) {
	w, err := scanWatchlist(s.pool.QueryRow(ctx, `SELECT `+watchlistCols+` FROM watchlists WHERE id = $1 AND user_id = $2`, id, userID))
	return w, notFound(err)
}

func (s *Store) DeleteWatchlist(ctx context.Context, userID, id string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM watchlists WHERE id = $1 AND user_id = $2`, id, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
