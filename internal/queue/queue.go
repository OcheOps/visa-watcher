// Package queue carries delivery IDs from the API/watcher to the notifier over a Redis stream.
// Postgres stays the source of truth: if a message is lost the notifier's sweep still finds the delivery.
package queue

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

const group = "notifier"

type Queue struct {
	rdb    *redis.Client
	stream string
}

type Message struct {
	ID         string
	DeliveryID string
}

func New(rdb *redis.Client, prefix string) *Queue {
	return &Queue{rdb: rdb, stream: prefix + "deliveries"}
}

func (q *Queue) Enqueue(ctx context.Context, deliveryIDs ...string) error {
	for _, id := range deliveryIDs {
		err := q.rdb.XAdd(ctx, &redis.XAddArgs{
			Stream: q.stream,
			MaxLen: 100_000,
			Approx: true,
			Values: map[string]any{"delivery_id": id},
		}).Err()
		if err != nil {
			return err
		}
	}
	return nil
}

func (q *Queue) EnsureGroup(ctx context.Context) error {
	err := q.rdb.XGroupCreateMkStream(ctx, q.stream, group, "0").Err()
	if err != nil && !strings.Contains(err.Error(), "BUSYGROUP") {
		return err
	}
	return nil
}

// Read blocks up to `block` for new messages for this consumer.
func (q *Queue) Read(ctx context.Context, consumer string, count int64, block time.Duration) ([]Message, error) {
	res, err := q.rdb.XReadGroup(ctx, &redis.XReadGroupArgs{
		Group:    group,
		Consumer: consumer,
		Streams:  []string{q.stream, ">"},
		Count:    count,
		Block:    block,
	}).Result()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Message
	for _, s := range res {
		for _, m := range s.Messages {
			id, _ := m.Values["delivery_id"].(string)
			out = append(out, Message{ID: m.ID, DeliveryID: id})
		}
	}
	return out, nil
}

func (q *Queue) Ack(ctx context.Context, ids ...string) error {
	if len(ids) == 0 {
		return nil
	}
	return q.rdb.XAck(ctx, q.stream, group, ids...).Err()
}
