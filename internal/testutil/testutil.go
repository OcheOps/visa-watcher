// Package testutil gives integration tests an isolated Postgres schema and Redis key prefix.
// Tests skip unless VW_TEST_DATABASE_URL and VW_TEST_REDIS_URL are set (see `make test-integration`).
package testutil

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/OcheOps/visa-watcher/internal/auth"
	"github.com/OcheOps/visa-watcher/internal/db"
)

// DB returns a pool whose search_path points at a fresh, migrated schema dropped at test end.
func DB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	base := os.Getenv("VW_TEST_DATABASE_URL")
	if base == "" {
		t.Skip("VW_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	schema := "t_" + randomLower(10)

	admin, err := pgxpool.New(ctx, base)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}

	u, err := url.Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	q.Set("search_path", schema+",public")
	u.RawQuery = q.Encode()

	pool, err := db.Connect(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		admin.Exec(context.Background(), fmt.Sprintf("DROP SCHEMA %s CASCADE", schema)) //nolint:errcheck
		admin.Close()
	})
	return pool
}

// Redis returns a client and a unique key prefix; keys under it are deleted at test end.
func Redis(t *testing.T) (*redis.Client, string) {
	t.Helper()
	raw := os.Getenv("VW_TEST_REDIS_URL")
	if raw == "" {
		t.Skip("VW_TEST_REDIS_URL not set")
	}
	opts, err := redis.ParseURL(raw)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	prefix := "test:" + randomLower(8) + ":"
	t.Cleanup(func() {
		ctx := context.Background()
		iter := rdb.Scan(ctx, 0, prefix+"*", 100).Iterator()
		for iter.Next(ctx) {
			rdb.Del(ctx, iter.Val())
		}
		rdb.Close()
	})
	return rdb, prefix
}

func randomLower(n int) string {
	const letters = "abcdefghijklmnopqrstuvwxyz"
	raw := auth.RandomString(n)
	out := make([]byte, n)
	for i := range out {
		out[i] = letters[int(raw[i])%len(letters)]
	}
	return string(out)
}
