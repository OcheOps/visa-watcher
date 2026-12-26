// Package store is the Postgres data layer. Every query that touches user data is scoped by user_id;
// methods return ErrNotFound rather than leaking whether another tenant's row exists.
package store

import (
	"context"
	"errors"
	"regexp"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrNotFound   = errors.New("not found")
	ErrEmailTaken = errors.New("email already registered")
)

type Store struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

var uuidRE = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// ValidUUID guards path parameters so malformed IDs become 404s instead of SQL errors.
func ValidUUID(s string) bool { return uuidRE.MatchString(s) }

func isUniqueViolation(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

func notFound(err error) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

type querier interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Audit records a security-relevant action. Failures are returned but callers usually just log them.
func (s *Store) Audit(ctx context.Context, userID *string, action string, details map[string]any, ip string) error {
	return audit(ctx, s.pool, userID, action, details, ip)
}

func audit(ctx context.Context, q querier, userID *string, action string, details map[string]any, ip string) error {
	if details == nil {
		details = map[string]any{}
	}
	_, err := q.Exec(ctx, `INSERT INTO audit_log (user_id, action, details, ip) VALUES ($1, $2, $3, NULLIF($4, ''))`,
		userID, action, details, ip)
	return err
}
