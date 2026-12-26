package notifications

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestFormatSlots(t *testing.T) {
	raw := json.RawMessage(`{"provider":"tlscontact","host":"uk.tlscontact.com","url":"https://uk.tlscontact.com/x",
		"slots":[{"provider":"tlscontact","centre":"Lagos","date":"2027-02-03","time":"08:15"}],"watches":["Before March"]}`)
	m, err := Format("slots", raw, time.UTC)
	if err != nil {
		t.Fatal(err)
	}
	if m.Subject != "Visa slot available: Lagos Wed 3 Feb 2027 08:15" {
		t.Errorf("subject %q", m.Subject)
	}
	for _, want := range []string{"TLScontact", "Before March", "https://uk.tlscontact.com/x", "never books"} {
		if !strings.Contains(m.Text, want) {
			t.Errorf("text missing %q:\n%s", want, m.Text)
		}
	}
}

func TestFormatTruncatesLongSlotLists(t *testing.T) {
	var slots []string
	for i := 1; i <= 15; i++ {
		slots = append(slots, `{"provider":"vfs","centre":"Lagos","date":"2027-02-`+twoDigit(i)+`"}`)
	}
	raw := json.RawMessage(`{"provider":"vfs","slots":[` + strings.Join(slots, ",") + `]}`)
	m, err := Format("slots", raw, time.UTC)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(m.Text, "and 5 more") {
		t.Errorf("expected truncation:\n%s", m.Text)
	}
}

func twoDigit(i int) string { return string(rune('0'+i/10)) + string(rune('0'+i%10)) }

func TestFormatAllKinds(t *testing.T) {
	for _, kind := range []string{"maybe_available", "session_expired", "blocked", "failing", "monitor_stale"} {
		m, err := Format(kind, json.RawMessage(`{"provider":"vfs","host":"visa.vfsglobal.com","failures":3,"reason":"timeout","last_checked_at":"2027-01-01T10:00:00Z"}`), time.UTC)
		if err != nil || m.Subject == "" || m.Text == "" {
			t.Errorf("%s: %v %+v", kind, err, m)
		}
	}
	if _, err := Format("nope", json.RawMessage(`{}`), time.UTC); err == nil {
		t.Error("unknown kind should error")
	}
}

func TestParseStart(t *testing.T) {
	cases := map[string]bool{
		"/start abcdefghijklmnop1234":              true,
		"/start@VisaWatcherBot abcdefghijklmnop12": true,
		"/start":                            false,
		"/start short":                      false,
		"/start abcdefghijklmnop1234 extra": false,
		"hello abcdefghijklmnop1234":        false,
		"/start abcdefghijklmnop12<script>": false,
	}
	for in, ok := range cases {
		if _, got := ParseStart(in); got != ok {
			t.Errorf("%q: got %v want %v", in, got, ok)
		}
	}
}

func TestTelegramSendAndErrors(t *testing.T) {
	var gotPath, gotBody string
	status := `{"ok":true,"result":{}}`
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Write([]byte(status)) //nolint:errcheck
	}))
	defer srv.Close()

	tg := &Telegram{Token: "123:abc", APIBase: srv.URL}
	if err := tg.Send(context.Background(), "42", Message{Subject: "S", Text: "T"}); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/bot123:abc/sendMessage" || !strings.Contains(gotBody, `"chat_id":"42"`) || strings.Contains(gotBody, "parse_mode") {
		t.Fatalf("path %s body %s", gotPath, gotBody)
	}

	status = `{"ok":false,"error_code":403,"description":"Forbidden: bot was blocked by the user"}`
	err := tg.Send(context.Background(), "42", Message{})
	var perm PermanentError
	if !errors.As(err, &perm) {
		t.Fatalf("403 should be permanent, got %v", err)
	}

	status = `{"ok":false,"error_code":429,"description":"Too Many Requests"}`
	if err := tg.Send(context.Background(), "42", Message{}); err == nil || errors.As(err, &perm) {
		t.Fatalf("429 should be retryable, got %v", err)
	}
}

func TestTelegramErrorsDoNotLeakToken(t *testing.T) {
	tg := &Telegram{Token: "SECRET-TOKEN", APIBase: "http://127.0.0.1:1", Client: &http.Client{Timeout: time.Second}}
	err := tg.Send(context.Background(), "1", Message{})
	if err == nil || strings.Contains(err.Error(), "SECRET-TOKEN") {
		t.Fatalf("error leaked token or nil: %v", err)
	}
}
