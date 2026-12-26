package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
}

type Session struct {
	ID         string
	UserID     string
	Client     string
	Name       string
	ExpiresAt  time.Time
	LastUsedAt time.Time
}

// CreateUser registers a user and gives them an email channel pointing at their account address.
func (s *Store) CreateUser(ctx context.Context, email, passwordHash, ip string) (User, error) {
	var u User
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx,
			`INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at`,
			email, passwordHash).Scan(&u.ID, &u.Email, &u.CreatedAt)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO channels (user_id, kind, target) VALUES ($1, 'email', $2)`, u.ID, u.Email); err != nil {
			return err
		}
		return audit(ctx, tx, &u.ID, "user.register", nil, ip)
	})
	if isUniqueViolation(err) {
		return User{}, ErrEmailTaken
	}
	return u, err
}

// CredentialsByEmail returns the user and password hash, or (nil, nil, nil) when the email is unknown.
func (s *Store) CredentialsByEmail(ctx context.Context, email string) (*User, *string, error) {
	var u User
	var hash string
	err := s.pool.QueryRow(ctx, `SELECT id, email, created_at, password_hash FROM users WHERE email = $1`, email).
		Scan(&u.ID, &u.Email, &u.CreatedAt, &hash)
	if err == pgx.ErrNoRows {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	return &u, &hash, nil
}

func (s *Store) UserByID(ctx context.Context, id string) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx, `SELECT id, email, created_at FROM users WHERE id = $1`, id).Scan(&u.ID, &u.Email, &u.CreatedAt)
	return u, notFound(err)
}

func (s *Store) CreateSession(ctx context.Context, userID string, tokenHash []byte, client, name string, ttl time.Duration) (Session, error) {
	sess := Session{UserID: userID, Client: client, Name: name}
	err := s.pool.QueryRow(ctx, `
		INSERT INTO sessions (user_id, token_hash, client, name, expires_at)
		VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
		RETURNING id, expires_at, last_used_at`,
		userID, tokenHash, client, name, ttl.Seconds()).Scan(&sess.ID, &sess.ExpiresAt, &sess.LastUsedAt)
	return sess, err
}

// SessionByTokenHash returns a live (unrevoked, unexpired) session and bumps last_used_at at most once a minute.
func (s *Store) SessionByTokenHash(ctx context.Context, hash []byte) (Session, error) {
	var sess Session
	err := s.pool.QueryRow(ctx, `
		UPDATE sessions SET last_used_at = CASE WHEN last_used_at < now() - interval '1 minute' THEN now() ELSE last_used_at END
		WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
		RETURNING id, user_id, client, name, expires_at, last_used_at`, hash).
		Scan(&sess.ID, &sess.UserID, &sess.Client, &sess.Name, &sess.ExpiresAt, &sess.LastUsedAt)
	return sess, notFound(err)
}

func (s *Store) RevokeSession(ctx context.Context, userID, sessionID string) error {
	tag, err := s.pool.Exec(ctx, `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, sessionID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

type SessionInfo struct {
	ID         string    `json:"id"`
	Client     string    `json:"client"`
	Name       string    `json:"name"`
	CreatedAt  time.Time `json:"created_at"`
	LastUsedAt time.Time `json:"last_used_at"`
	ExpiresAt  time.Time `json:"expires_at"`
}

func (s *Store) ListSessions(ctx context.Context, userID string) ([]SessionInfo, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, client, name, created_at, last_used_at, expires_at FROM sessions
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
		ORDER BY last_used_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (SessionInfo, error) {
		var si SessionInfo
		err := r.Scan(&si.ID, &si.Client, &si.Name, &si.CreatedAt, &si.LastUsedAt, &si.ExpiresAt)
		return si, err
	})
}
