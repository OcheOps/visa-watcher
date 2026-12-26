package detection

import (
	"testing"
	"time"
)

var now = time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC)

func slot(date string) Slot { return Slot{Provider: "vfs", Centre: "Lagos", Date: date} }

func TestWatchMatches(t *testing.T) {
	today := "2027-01-01"
	cases := []struct {
		name string
		w    Watch
		s    Slot
		want bool
	}{
		{"any provider", Watch{Provider: "any", Enabled: true}, slot("2027-02-01"), true},
		{"wrong provider", Watch{Provider: "tlscontact", Enabled: true}, slot("2027-02-01"), false},
		{"centre substring case-insensitive", Watch{Provider: "any", Centre: "lag", Enabled: true}, slot("2027-02-01"), true},
		{"centre mismatch", Watch{Provider: "any", Centre: "abuja", Enabled: true}, slot("2027-02-01"), false},
		{"before earliest", Watch{Provider: "any", Earliest: "2027-02-02", Enabled: true}, slot("2027-02-01"), false},
		{"on deadline", Watch{Provider: "any", Latest: "2027-02-01", Enabled: true}, slot("2027-02-01"), true},
		{"after deadline", Watch{Provider: "any", Latest: "2027-01-31", Enabled: true}, slot("2027-02-01"), false},
		{"past slot", Watch{Provider: "any", Enabled: true}, slot("2026-12-31"), false},
		{"disabled", Watch{Provider: "any"}, slot("2027-02-01"), false},
	}
	for _, c := range cases {
		if got := c.w.Matches(c.s, today); got != c.want {
			t.Errorf("%s: got %v want %v", c.name, got, c.want)
		}
	}
}

func TestEvaluateFreshSlots(t *testing.T) {
	a, b := slot("2027-02-01"), slot("2027-01-15")
	out := Evaluate(Input{Reading: Reading{Status: StatusSlots, Slots: []Slot{a, a}}, Now: now})
	if len(out.Alerts) != 1 || len(out.Alerts[0].Payload["slots"].([]Slot)) != 1 {
		t.Fatalf("want one alert with one slot, got %+v", out.Alerts)
	}
	if len(out.SeenUpdates) != 1 || !out.SeenUpdates[0].FirstSeen.Equal(now) {
		t.Fatalf("bad seen updates %+v", out.SeenUpdates)
	}

	seen := map[string]SeenSlot{a.Key(): {FirstSeen: now, LastSeen: now}}
	later := now.Add(time.Minute)
	out = Evaluate(Input{
		Prev:    Prev{Exists: true, Status: StatusSlots},
		Reading: Reading{Status: StatusSlots, Slots: []Slot{a, b}},
		Seen:    seen,
		Now:     later,
	})
	got := out.Alerts[0].Payload["slots"].([]Slot)
	if len(out.Alerts) != 1 || len(got) != 1 || got[0] != b {
		t.Fatalf("only the earlier slot should be new, got %+v", out.Alerts)
	}
	for _, u := range out.SeenUpdates {
		if u.Key == a.Key() && !u.FirstSeen.Equal(now) {
			t.Errorf("known slot first_seen should be kept")
		}
	}
}

func TestEvaluateReappearance(t *testing.T) {
	a := slot("2027-02-01")
	seen := map[string]SeenSlot{a.Key(): {FirstSeen: now, LastSeen: now}}
	out := Evaluate(Input{Reading: Reading{Status: StatusSlots, Slots: []Slot{a}}, Seen: seen, Now: now.Add(ReappearAfter - time.Second)})
	if len(out.Alerts) != 0 {
		t.Fatal("still within window, should not alert")
	}
	out = Evaluate(Input{Reading: Reading{Status: StatusSlots, Slots: []Slot{a}}, Seen: seen, Now: now.Add(ReappearAfter)})
	if len(out.Alerts) != 1 {
		t.Fatal("reappeared slot should alert")
	}
}

func TestEvaluateWatchFilter(t *testing.T) {
	out := Evaluate(Input{
		Reading: Reading{Status: StatusSlots, Slots: []Slot{slot("2027-03-01")}},
		Watches: []Watch{{Label: "Feb", Provider: "any", Latest: "2027-02-28", Enabled: true}},
		Now:     now,
	})
	if len(out.Alerts) != 0 || len(out.SeenUpdates) != 0 {
		t.Fatalf("non-qualifying slot must not alert or be marked seen: %+v", out)
	}
	out = Evaluate(Input{
		Reading: Reading{Status: StatusSlots, Slots: []Slot{slot("2027-02-10")}},
		Watches: []Watch{{Label: "Feb", Provider: "any", Latest: "2027-02-28", Enabled: true}},
		Now:     now,
	})
	if w := out.Alerts[0].Payload["watches"].([]string); len(w) != 1 || w[0] != "Feb" {
		t.Fatalf("watch labels: %v", w)
	}
}

func TestEvaluateStateTransitions(t *testing.T) {
	for _, st := range []Status{StatusSessionExpired, StatusBlocked, StatusMaybeAvailable} {
		out := Evaluate(Input{Prev: Prev{Exists: true, Status: StatusNoSlots}, Reading: Reading{Status: st}, Now: now})
		if len(out.Alerts) != 1 {
			t.Errorf("%s: want alert on transition", st)
		}
		out = Evaluate(Input{Prev: Prev{Exists: true, Status: st}, Reading: Reading{Status: st}, Now: now})
		if len(out.Alerts) != 0 {
			t.Errorf("%s: no repeat alert while unchanged", st)
		}
	}
}

func TestEvaluateFailures(t *testing.T) {
	prev := Prev{Exists: true, Status: StatusNoSlots}
	var alerts int
	for i := 1; i <= FailingAlertAfter+2; i++ {
		out := Evaluate(Input{Prev: prev, Reading: Reading{Status: StatusError, Detail: "timeout"}, Now: now})
		alerts += len(out.Alerts)
		if out.ConsecutiveFailures != i {
			t.Fatalf("failures = %d want %d", out.ConsecutiveFailures, i)
		}
		prev = Prev{Exists: true, Status: StatusError, ConsecutiveFailures: out.ConsecutiveFailures}
	}
	if alerts != 1 {
		t.Fatalf("want exactly one failing alert, got %d", alerts)
	}
	if out := Evaluate(Input{Prev: prev, Reading: Reading{Status: StatusNoSlots}, Now: now}); out.ConsecutiveFailures != 0 {
		t.Fatal("success should reset failures")
	}
	// Session expiry is not a monitoring failure and must not reset or bump the counter.
	if out := Evaluate(Input{Prev: prev, Reading: Reading{Status: StatusSessionExpired}, Now: now}); out.ConsecutiveFailures != prev.ConsecutiveFailures {
		t.Fatal("session_expired should leave failures untouched")
	}
}

func TestValidateSlot(t *testing.T) {
	if err := ValidateSlot(Slot{Provider: "vfs", Centre: "Lagos", Date: "2027-02-30"}); err == nil {
		t.Error("invalid date accepted")
	}
	if err := ValidateSlot(Slot{Provider: "vfs", Centre: "Lagos", Date: "2027-02-03", Time: "25:00"}); err == nil {
		t.Error("invalid time accepted")
	}
	if err := ValidateSlot(Slot{Provider: "vfs", Centre: "Lagos", Date: "2027-02-03", Time: "09:30"}); err != nil {
		t.Error(err)
	}
}
