package notifications

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type Telegram struct {
	Token   string
	APIBase string
	Client  *http.Client
}

type tgResponse struct {
	OK          bool            `json:"ok"`
	Description string          `json:"description"`
	ErrorCode   int             `json:"error_code"`
	Result      json.RawMessage `json:"result"`
	Parameters  struct {
		RetryAfter int `json:"retry_after"`
	} `json:"parameters"`
}

func (t *Telegram) call(ctx context.Context, method string, body any, result any) error {
	buf, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("%s/bot%s/%s", t.APIBase, t.Token, method), bytes.NewReader(buf))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	client := t.Client
	if client == nil {
		client = &http.Client{Timeout: 70 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		// Strip the URL: it contains the bot token.
		return fmt.Errorf("telegram %s: request failed", method)
	}
	defer resp.Body.Close()
	var r tgResponse
	if err := json.NewDecoder(resp.Body).Decode(&r); err != nil {
		return fmt.Errorf("telegram %s: bad response (HTTP %d)", method, resp.StatusCode)
	}
	if !r.OK {
		err := fmt.Errorf("telegram %s: %d %s", method, r.ErrorCode, r.Description)
		// 400 (chat not found) and 403 (bot blocked by user) won't succeed on retry.
		if r.ErrorCode == 400 || r.ErrorCode == 403 {
			return Permanent(err)
		}
		return err
	}
	if result != nil {
		return json.Unmarshal(r.Result, result)
	}
	return nil
}

// Send delivers a plain-text message (no parse mode, so user-controlled text can't inject markup).
func (t *Telegram) Send(ctx context.Context, chatID string, msg Message) error {
	text := msg.Subject + "\n\n" + msg.Text
	if len(text) > 4000 {
		text = text[:4000] + "…"
	}
	return t.call(ctx, "sendMessage", map[string]any{
		"chat_id":                  chatID,
		"text":                     text,
		"disable_web_page_preview": true,
	}, nil)
}

type Update struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Text string `json:"text"`
		Chat struct {
			ID   int64  `json:"id"`
			Type string `json:"type"`
		} `json:"chat"`
	} `json:"message"`
}

// GetUpdates long-polls for messages to the bot.
func (t *Telegram) GetUpdates(ctx context.Context, offset int64, timeout time.Duration) ([]Update, error) {
	var updates []Update
	err := t.call(ctx, "getUpdates", map[string]any{
		"offset":          offset,
		"timeout":         int(timeout.Seconds()),
		"allowed_updates": []string{"message"},
	}, &updates)
	return updates, err
}

// ParseStart extracts the link code from "/start <code>" (what a t.me/<bot>?start=<code> link sends).
func ParseStart(text string) (string, bool) {
	fields := strings.Fields(text)
	if len(fields) != 2 || (fields[0] != "/start" && !strings.HasPrefix(fields[0], "/start@")) {
		return "", false
	}
	code := fields[1]
	if len(code) < 16 || len(code) > 64 {
		return "", false
	}
	for _, r := range code {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_' || r == '-') {
			return "", false
		}
	}
	return code, true
}

func ChatIDString(id int64) string { return strconv.FormatInt(id, 10) }
