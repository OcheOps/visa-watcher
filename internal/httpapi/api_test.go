package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/OcheOps/visa-watcher/internal/httpapi"
	"github.com/OcheOps/visa-watcher/internal/notifications"
	"github.com/OcheOps/visa-watcher/internal/queue"
	"github.com/OcheOps/visa-watcher/internal/ratelimit"
	"github.com/OcheOps/visa-watcher/internal/store"
	"github.com/OcheOps/visa-watcher/internal/testutil"
)

var testNow = time.Date(2027, 1, 10, 9, 0, 0, 0, time.UTC)

type env struct {
	t     *testing.T
	srv   *httptest.Server
	pool  *pgxpool.Pool
	store *store.Store
	queue *queue.Queue
}

func newEnv(t *testing.T) *env {
	pool := testutil.DB(t)
	rdb, prefix := testutil.Redis(t)
	st := store.New(pool)
	q := queue.New(rdb, prefix)
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	api := httpapi.New(st, ratelimit.New(rdb, prefix), q, log, httpapi.Options{
		TelegramBotUsername: "VisaWatcherTestBot",
		Location:            time.UTC,
		Now:                 func() time.Time { return testNow },
	})
	srv := httptest.NewServer(api.Handler())
	t.Cleanup(srv.Close)
	return &env{t: t, srv: srv, pool: pool, store: st, queue: q}
}

type resp struct {
	Status int
	Body   map[string]any
}

func (e *env) do(method, path, token string, body any) resp {
	e.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, e.srv.URL+path, rdr)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	r, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer r.Body.Close()
	out := resp{Status: r.StatusCode}
	raw, _ := io.ReadAll(r.Body)
	if len(raw) > 0 {
		json.Unmarshal(raw, &out.Body) //nolint:errcheck
	}
	return out
}

func (e *env) register(email, client string) string {
	e.t.Helper()
	r := e.do("POST", "/v1/auth/register", "", map[string]any{"email": email, "password": "a-long-password", "client": client})
	if r.Status != 201 {
		e.t.Fatalf("register: %d %v", r.Status, r.Body)
	}
	return r.Body["token"].(string)
}

var readingSeq atomic.Int64

func reading(status string, slots ...map[string]any) map[string]any {
	n := readingSeq.Add(1)
	body := map[string]any{
		"client_reading_id": fmt.Sprintf("00000000-0000-4000-8000-%012d", n),
		"provider":          "tlscontact",
		"url":               "https://uk.tlscontact.com/appointment/ngLOS2gb/123",
		"status":            status,
		"next_check_at":     testNow.Add(5 * time.Minute),
	}
	if len(slots) > 0 {
		body["slots"] = slots
	}
	return body
}

func slot(date, tm string) map[string]any {
	return map[string]any{"centre": "Lagos", "date": date, "time": tm}
}

func TestAuthFlow(t *testing.T) {
	e := newEnv(t)
	token := e.register("Ada@Example.com", "web")

	if r := e.do("GET", "/v1/me", token, nil); r.Status != 200 || r.Body["user"].(map[string]any)["email"] != "ada@example.com" {
		t.Fatalf("me: %d %v", r.Status, r.Body)
	}
	if r := e.do("POST", "/v1/auth/register", "", map[string]any{"email": "ada@example.com", "password": "another-password"}); r.Status != 409 {
		t.Fatalf("duplicate email: %d", r.Status)
	}
	if r := e.do("POST", "/v1/auth/login", "", map[string]any{"email": "ada@example.com", "password": "wrong-password"}); r.Status != 401 {
		t.Fatalf("bad password: %d", r.Status)
	}
	if r := e.do("POST", "/v1/auth/login", "", map[string]any{"email": "nobody@example.com", "password": "whatever-pass"}); r.Status != 401 {
		t.Fatalf("unknown user: %d", r.Status)
	}
	login := e.do("POST", "/v1/auth/login", "", map[string]any{"email": "ADA@example.com", "password": "a-long-password", "client": "extension", "name": "Chrome"})
	if login.Status != 200 {
		t.Fatalf("login: %d %v", login.Status, login.Body)
	}
	ext := login.Body["token"].(string)

	if r := e.do("GET", "/v1/sessions", ext, nil); r.Status != 200 || len(r.Body["sessions"].([]any)) != 2 {
		t.Fatalf("sessions: %v", r.Body)
	}
	if r := e.do("POST", "/v1/auth/logout", ext, nil); r.Status != 204 {
		t.Fatalf("logout: %d", r.Status)
	}
	if r := e.do("GET", "/v1/me", ext, nil); r.Status != 401 {
		t.Fatalf("revoked token still works: %d", r.Status)
	}
	if r := e.do("GET", "/v1/me", "vw_garbage", nil); r.Status != 401 {
		t.Fatalf("garbage token: %d", r.Status)
	}
}

func TestRegisterValidation(t *testing.T) {
	e := newEnv(t)
	cases := []map[string]any{
		{"email": "not-an-email", "password": "a-long-password"},
		{"email": "a@b", "password": "a-long-password"},
		{"email": "a@example.com", "password": "short"},
		{"email": "a@example.com", "password": "a-long-password", "client": "mobile"},
	}
	for _, c := range cases {
		if r := e.do("POST", "/v1/auth/register", "", c); r.Status != 422 {
			t.Errorf("%v: got %d", c, r.Status)
		}
	}
	if r := e.do("POST", "/v1/auth/register", "", map[string]any{"email": "a@example.com", "password": "a-long-password", "admin": true}); r.Status != 400 {
		t.Errorf("unknown field accepted: %d", r.Status)
	}
}

func TestLoginRateLimit(t *testing.T) {
	e := newEnv(t)
	e.register("rl@example.com", "web")
	var last int
	for i := 0; i < 11; i++ {
		last = e.do("POST", "/v1/auth/login", "", map[string]any{"email": "rl@example.com", "password": "wrong-password"}).Status
	}
	if last != 429 {
		t.Fatalf("expected 429 after repeated failures, got %d", last)
	}
}

func TestWatchlistCRUDAndTenantIsolation(t *testing.T) {
	e := newEnv(t)
	alice := e.register("alice@example.com", "web")
	bob := e.register("bob@example.com", "web")

	r := e.do("POST", "/v1/watchlists", alice, map[string]any{"label": "UK Lagos", "provider": "tlscontact", "centre": "Lagos", "latest": "2027-03-01"})
	if r.Status != 201 {
		t.Fatalf("create: %d %v", r.Status, r.Body)
	}
	id := r.Body["id"].(string)
	if r.Body["enabled"] != true || r.Body["latest"] != "2027-03-01" || r.Body["earliest"] != nil {
		t.Fatalf("defaults: %v", r.Body)
	}

	for _, bad := range []map[string]any{
		{"label": ""},
		{"label": "x", "provider": "embassy"},
		{"label": "x", "earliest": "2027-13-01"},
		{"label": "x", "earliest": "2027-03-02", "latest": "2027-03-01"},
	} {
		if r := e.do("POST", "/v1/watchlists", alice, bad); r.Status != 422 {
			t.Errorf("%v: got %d", bad, r.Status)
		}
	}

	// Bob can't see, read, change or delete Alice's watchlist — and gets 404, not 403.
	if r := e.do("GET", "/v1/watchlists", bob, nil); len(r.Body["watchlists"].([]any)) != 0 {
		t.Fatal("bob sees alice's watchlists")
	}
	for _, m := range []string{"GET", "DELETE"} {
		if r := e.do(m, "/v1/watchlists/"+id, bob, nil); r.Status != 404 {
			t.Errorf("bob %s: %d", m, r.Status)
		}
	}
	if r := e.do("PUT", "/v1/watchlists/"+id, bob, map[string]any{"label": "pwned"}); r.Status != 404 {
		t.Errorf("bob PUT: %d", r.Status)
	}

	r = e.do("PUT", "/v1/watchlists/"+id, alice, map[string]any{"label": "UK Lagos", "provider": "tlscontact", "enabled": false})
	if r.Status != 200 || r.Body["enabled"] != false || r.Body["latest"] != nil {
		t.Fatalf("replace: %d %v", r.Status, r.Body)
	}
	if r := e.do("GET", "/v1/watchlists/not-a-uuid", alice, nil); r.Status != 404 {
		t.Errorf("malformed id: %d", r.Status)
	}
	if r := e.do("DELETE", "/v1/watchlists/"+id, alice, nil); r.Status != 204 {
		t.Fatalf("delete: %d", r.Status)
	}
	if r := e.do("GET", "/v1/watchlists/"+id, alice, nil); r.Status != 404 {
		t.Fatalf("deleted still readable: %d", r.Status)
	}
}

func TestReadingsRaiseAlertsAndDeliveries(t *testing.T) {
	e := newEnv(t)
	ext := e.register("ext@example.com", "extension")
	e.do("POST", "/v1/watchlists", ext, map[string]any{"label": "Before March", "provider": "any", "latest": "2027-02-28"})

	// No slots: no alert.
	r := e.do("POST", "/v1/readings", ext, reading("no_slots"))
	if r.Status != 202 || len(r.Body["alerts"].([]any)) != 0 {
		t.Fatalf("no_slots: %d %v", r.Status, r.Body)
	}

	// One qualifying slot, one outside the watch.
	body := reading("slots", slot("2027-02-03", "08:15"), slot("2027-04-01", "09:00"))
	r = e.do("POST", "/v1/readings", ext, body)
	if r.Status != 202 || fmt.Sprint(r.Body["alerts"]) != "[slots]" {
		t.Fatalf("slots: %d %v", r.Status, r.Body)
	}

	// Retrying the same reading is a no-op.
	r = e.do("POST", "/v1/readings", ext, body)
	if r.Status != 200 || r.Body["duplicate"] != true {
		t.Fatalf("retry: %d %v", r.Status, r.Body)
	}

	// Same slot again in a new reading: suppressed. An earlier one appears: alerts.
	r = e.do("POST", "/v1/readings", ext, reading("slots", slot("2027-02-03", "08:15")))
	if len(r.Body["alerts"].([]any)) != 0 {
		t.Fatalf("repeat slot alerted: %v", r.Body)
	}
	r = e.do("POST", "/v1/readings", ext, reading("slots", slot("2027-02-03", "08:15"), slot("2027-01-20", "10:00")))
	if fmt.Sprint(r.Body["alerts"]) != "[slots]" {
		t.Fatalf("earlier slot: %v", r.Body)
	}

	// Session expiry alerts once.
	if r := e.do("POST", "/v1/readings", ext, reading("session_expired")); fmt.Sprint(r.Body["alerts"]) != "[session_expired]" {
		t.Fatalf("session_expired: %v", r.Body)
	}
	if r := e.do("POST", "/v1/readings", ext, reading("session_expired")); len(r.Body["alerts"].([]any)) != 0 {
		t.Fatalf("repeat session_expired: %v", r.Body)
	}

	alerts := e.do("GET", "/v1/alerts", ext, nil).Body["alerts"].([]any)
	if len(alerts) != 3 {
		t.Fatalf("want 3 alerts, got %d", len(alerts))
	}
	newest := alerts[0].(map[string]any)
	if newest["kind"] != "session_expired" {
		t.Fatalf("ordering: %v", newest)
	}
	slotsAlert := alerts[2].(map[string]any)
	payload := slotsAlert["payload"].(map[string]any)
	if got := payload["slots"].([]any); len(got) != 1 || got[0].(map[string]any)["date"] != "2027-02-03" {
		t.Fatalf("slot payload: %v", payload)
	}
	if d := slotsAlert["deliveries"].([]any); len(d) != 1 || d[0].(map[string]any)["channel"] != "email" {
		t.Fatalf("deliveries: %v", d)
	}

	mons := e.do("GET", "/v1/monitors", ext, nil).Body["monitors"].([]any)
	if len(mons) != 1 || mons[0].(map[string]any)["status"] != "session_expired" {
		t.Fatalf("monitors: %v", mons)
	}
}

func TestReadingValidation(t *testing.T) {
	e := newEnv(t)
	web := e.register("web@example.com", "web")
	if r := e.do("POST", "/v1/readings", web, reading("no_slots")); r.Status != 403 {
		t.Fatalf("web session posted reading: %d", r.Status)
	}
	ext := e.do("POST", "/v1/auth/login", "", map[string]any{"email": "web@example.com", "password": "a-long-password", "client": "extension"}).Body["token"].(string)

	mutate := func(f func(map[string]any)) map[string]any { b := reading("no_slots"); f(b); return b }
	cases := map[string]map[string]any{
		"bad uuid":        mutate(func(b map[string]any) { b["client_reading_id"] = "nope" }),
		"http url":        mutate(func(b map[string]any) { b["url"] = "http://uk.tlscontact.com/x" }),
		"host mismatch":   mutate(func(b map[string]any) { b["url"] = "https://evil.example/tlscontact.com" }),
		"lookalike host":  mutate(func(b map[string]any) { b["url"] = "https://uk.tlscontact.com.evil.example/" }),
		"unknown status":  mutate(func(b map[string]any) { b["status"] = "great" }),
		"slots w/o slots": mutate(func(b map[string]any) { b["status"] = "slots" }),
		"slots on no_slots": mutate(func(b map[string]any) {
			b["slots"] = []map[string]any{slot("2027-02-01", "")}
		}),
		"bad slot date": mutate(func(b map[string]any) {
			b["status"] = "slots"
			b["slots"] = []map[string]any{slot("2027-02-30", "")}
		}),
		"provider mismatch": mutate(func(b map[string]any) {
			b["status"] = "slots"
			b["slots"] = []map[string]any{{"provider": "vfs", "centre": "Lagos", "date": "2027-02-01"}}
		}),
	}
	for name, body := range cases {
		if r := e.do("POST", "/v1/readings", ext, body); r.Status != 422 {
			t.Errorf("%s: got %d %v", name, r.Status, r.Body)
		}
	}
}

func TestReadingsAreTenantScoped(t *testing.T) {
	e := newEnv(t)
	a := e.register("a@example.com", "extension")
	b := e.register("b@example.com", "extension")
	s := slot("2027-02-03", "08:15")
	if r := e.do("POST", "/v1/readings", a, reading("slots", s)); fmt.Sprint(r.Body["alerts"]) != "[slots]" {
		t.Fatalf("a: %v", r.Body)
	}
	// Same slot for another user is new to them.
	if r := e.do("POST", "/v1/readings", b, reading("slots", s)); fmt.Sprint(r.Body["alerts"]) != "[slots]" {
		t.Fatalf("b: %v", r.Body)
	}
	if n := len(e.do("GET", "/v1/alerts", b, nil).Body["alerts"].([]any)); n != 1 {
		t.Fatalf("b sees %d alerts", n)
	}
	if n := len(e.do("GET", "/v1/monitors", b, nil).Body["monitors"].([]any)); n != 1 {
		t.Fatalf("b sees %d monitors", n)
	}
}

type fakeSender struct {
	sent []string
	err  error
}

func (f *fakeSender) Send(_ context.Context, target string, msg notifications.Message) error {
	if f.err != nil {
		return f.err
	}
	f.sent = append(f.sent, target+": "+msg.Subject)
	return nil
}

func TestNotifierDeliversOnceAndRetries(t *testing.T) {
	e := newEnv(t)
	if err := e.queue.EnsureGroup(context.Background()); err != nil {
		t.Fatal(err)
	}
	ext := e.register("n@example.com", "extension")
	e.do("POST", "/v1/readings", ext, reading("slots", slot("2027-02-03", "08:15")))

	ctx := context.Background()
	msgs, err := e.queue.Read(ctx, "test", 10, time.Second)
	if err != nil || len(msgs) != 1 {
		t.Fatalf("queue: %v %v", msgs, err)
	}

	email := &fakeSender{err: fmt.Errorf("smtp down")}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	clock := time.Now()
	d := &notifications.Dispatcher{Store: e.store, Senders: map[string]notifications.Sender{"email": email}, Log: log, Location: time.UTC, Now: func() time.Time { return clock }}

	// First attempt fails and is scheduled for retry.
	if err := d.Process(ctx, msgs[0].DeliveryID); err != nil {
		t.Fatal(err)
	}
	var status string
	var attempts int
	e.pool.QueryRow(ctx, "SELECT status, attempts FROM deliveries WHERE id = $1", msgs[0].DeliveryID).Scan(&status, &attempts) //nolint:errcheck
	if status != "failed" || attempts != 1 {
		t.Fatalf("after failure: %s/%d", status, attempts)
	}
	// Not due yet: processing again does nothing.
	email.err = nil
	d.Process(ctx, msgs[0].DeliveryID) //nolint:errcheck
	if len(email.sent) != 0 {
		t.Fatal("retried before backoff elapsed")
	}

	// Make it due; the sweep finds it; it sends once even if processed twice.
	e.pool.Exec(ctx, "UPDATE deliveries SET next_attempt_at = now() - interval '1 second'") //nolint:errcheck
	due, err := e.store.DueDeliveries(ctx, 10)
	if err != nil || len(due) != 1 {
		t.Fatalf("due: %v %v", due, err)
	}
	d.Process(ctx, due[0]) //nolint:errcheck
	d.Process(ctx, due[0]) //nolint:errcheck
	if len(email.sent) != 1 || !strings.HasPrefix(email.sent[0], "n@example.com: Visa slot available: Lagos") {
		t.Fatalf("sent: %v", email.sent)
	}
	e.pool.QueryRow(ctx, "SELECT status FROM deliveries WHERE id = $1", due[0]).Scan(&status) //nolint:errcheck
	if status != "sent" {
		t.Fatalf("status %s", status)
	}
}

func TestNotifierDeadLettersUnconfiguredChannel(t *testing.T) {
	e := newEnv(t)
	ext := e.register("dl@example.com", "extension")
	e.do("POST", "/v1/readings", ext, reading("session_expired"))
	ctx := context.Background()
	due, _ := e.store.DueDeliveries(ctx, 10)
	d := &notifications.Dispatcher{Store: e.store, Senders: map[string]notifications.Sender{}, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Location: time.UTC}
	d.Process(ctx, due[0]) //nolint:errcheck
	var status string
	e.pool.QueryRow(ctx, "SELECT status FROM deliveries WHERE id = $1", due[0]).Scan(&status) //nolint:errcheck
	if status != "dead" {
		t.Fatalf("status %s", status)
	}
	if again, _ := e.store.DueDeliveries(ctx, 10); len(again) != 0 {
		t.Fatal("dead delivery still due")
	}
}

func TestTelegramLinking(t *testing.T) {
	e := newEnv(t)
	tok := e.register("tg@example.com", "web")
	r := e.do("POST", "/v1/channels/telegram/link", tok, nil)
	if r.Status != 201 || !strings.HasPrefix(r.Body["url"].(string), "https://t.me/VisaWatcherTestBot?start=") {
		t.Fatalf("link: %d %v", r.Status, r.Body)
	}
	code := r.Body["code"].(string)

	linker := &notifications.TelegramLinker{Store: e.store, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	update := func(text, chatType string) notifications.Update {
		var u notifications.Update
		json.Unmarshal([]byte(fmt.Sprintf(`{"update_id":1,"message":{"text":%q,"chat":{"id":555,"type":%q}}}`, text, chatType)), &u) //nolint:errcheck
		return u
	}
	if reply := linker.HandleUpdate(context.Background(), update("/start "+code, "group")); reply != "" {
		t.Fatal("group chats must be ignored")
	}
	if reply := linker.HandleUpdate(context.Background(), update("/start "+code, "private")); !strings.Contains(reply, "Linked") {
		t.Fatalf("reply %q", reply)
	}
	if reply := linker.HandleUpdate(context.Background(), update("/start "+code, "private")); !strings.Contains(reply, "expired") {
		t.Fatalf("code reuse: %q", reply)
	}

	chans := e.do("GET", "/v1/channels", tok, nil).Body["channels"].([]any)
	var tg map[string]any
	for _, c := range chans {
		if c.(map[string]any)["kind"] == "telegram" {
			tg = c.(map[string]any)
		}
	}
	if tg == nil || tg["target"] != "555" {
		t.Fatalf("channels: %v", chans)
	}

	// Another user can't touch it.
	other := e.register("other@example.com", "web")
	if r := e.do("PATCH", "/v1/channels/"+tg["id"].(string), other, map[string]any{"enabled": false}); r.Status != 404 {
		t.Fatalf("cross-tenant patch: %d", r.Status)
	}
	if r := e.do("PATCH", "/v1/channels/"+tg["id"].(string), tok, map[string]any{"enabled": false}); r.Status != 200 || r.Body["enabled"] != false {
		t.Fatalf("patch: %d %v", r.Status, r.Body)
	}
}

func TestStaleMonitorAlert(t *testing.T) {
	e := newEnv(t)
	ext := e.register("stale@example.com", "extension")
	// The API clock is fixed in tests; move the monitor's schedule into the DB's past directly.
	e.do("POST", "/v1/readings", ext, reading("no_slots"))
	ctx := context.Background()
	e.pool.Exec(ctx, "UPDATE monitors SET next_check_at = now() - interval '1 hour', checked_at = now() - interval '70 minutes'") //nolint:errcheck

	alerts, deliveries, err := e.store.RaiseStaleAlerts(ctx, 15*time.Minute, 10)
	if err != nil || len(alerts) != 1 || len(deliveries) != 1 {
		t.Fatalf("stale: %v %v %v", alerts, deliveries, err)
	}
	// Once per silence.
	if alerts, _, _ := e.store.RaiseStaleAlerts(ctx, 15*time.Minute, 10); len(alerts) != 0 {
		t.Fatal("stale alert repeated")
	}
	if mons := e.do("GET", "/v1/monitors", ext, nil).Body["monitors"].([]any); mons[0].(map[string]any)["stale"] != true {
		t.Fatalf("monitor not marked stale: %v", mons)
	}

	// A paused monitor (session expired) is never stale.
	e.do("POST", "/v1/readings", ext, reading("session_expired"))
	e.pool.Exec(ctx, "UPDATE monitors SET next_check_at = now() - interval '1 hour', checked_at = now() - interval '70 minutes', stale_alerted_at = NULL") //nolint:errcheck
	if alerts, _, _ := e.store.RaiseStaleAlerts(ctx, 15*time.Minute, 10); len(alerts) != 0 {
		t.Fatal("paused monitor flagged stale")
	}
}

func TestCORS(t *testing.T) {
	pool := testutil.DB(t)
	rdb, prefix := testutil.Redis(t)
	api := httpapi.New(store.New(pool), ratelimit.New(rdb, prefix), queue.New(rdb, prefix), slog.New(slog.NewTextHandler(io.Discard, nil)),
		httpapi.Options{CORSOrigins: []string{"https://app.visawatcher.example"}})
	srv := httptest.NewServer(api.Handler())
	defer srv.Close()

	check := func(origin string) string {
		req, _ := http.NewRequest("OPTIONS", srv.URL+"/v1/me", nil)
		req.Header.Set("Origin", origin)
		r, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		r.Body.Close()
		return r.Header.Get("Access-Control-Allow-Origin")
	}
	if got := check("https://app.visawatcher.example"); got != "https://app.visawatcher.example" {
		t.Errorf("allowed origin: %q", got)
	}
	if got := check("https://evil.example"); got != "" {
		t.Errorf("disallowed origin got %q", got)
	}
}
