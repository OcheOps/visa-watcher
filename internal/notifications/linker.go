package notifications

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/OcheOps/visa-watcher/internal/store"
)

// TelegramLinker handles "/start <code>" messages sent to the bot, linking the chat to a user.
type TelegramLinker struct {
	Bot   *Telegram
	Store *store.Store
	Log   *slog.Logger
}

const (
	linkedReply  = "✅ Linked. You'll get Visa Watcher alerts here."
	invalidReply = "That link has expired or was already used. Generate a new one from the Visa Watcher extension."
	helpReply    = "Open the Visa Watcher extension and use \"Connect Telegram\" to link this chat."
)

// HandleUpdate processes one update and returns the reply to send (empty for none).
func (l *TelegramLinker) HandleUpdate(ctx context.Context, u Update) string {
	if u.Message == nil {
		return ""
	}
	if u.Message.Chat.Type != "private" {
		return ""
	}
	code, ok := ParseStart(u.Message.Text)
	if !ok {
		return helpReply
	}
	userID, err := l.Store.LinkTelegram(ctx, code, ChatIDString(u.Message.Chat.ID))
	if errors.Is(err, store.ErrNotFound) {
		return invalidReply
	}
	if err != nil {
		l.Log.Error("link telegram", "err", err)
		return "Something went wrong linking this chat. Please try again."
	}
	l.Log.Info("telegram linked", "user_id", userID)
	return linkedReply
}

// Run long-polls getUpdates until ctx is cancelled.
func (l *TelegramLinker) Run(ctx context.Context) {
	var offset int64
	for ctx.Err() == nil {
		updates, err := l.Bot.GetUpdates(ctx, offset, 50*time.Second)
		if err != nil {
			if ctx.Err() == nil {
				l.Log.Warn("telegram getUpdates", "err", err)
				sleep(ctx, 5*time.Second)
			}
			continue
		}
		for _, u := range updates {
			offset = u.UpdateID + 1
			if reply := l.HandleUpdate(ctx, u); reply != "" {
				if err := l.Bot.Send(ctx, ChatIDString(u.Message.Chat.ID), Message{Subject: "Visa Watcher", Text: reply}); err != nil {
					l.Log.Warn("telegram reply", "err", err)
				}
			}
		}
	}
}

func sleep(ctx context.Context, d time.Duration) {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
	case <-t.C:
	}
}
