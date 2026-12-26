// Package detection decides, from one extension reading, which alerts a user should get.
// It mirrors apps/extension/src/core/engine.ts so browser and server agree on what is "new".
package detection

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

type Status string

const (
	StatusSlots          Status = "slots"
	StatusNoSlots        Status = "no_slots"
	StatusMaybeAvailable Status = "maybe_available"
	StatusSessionExpired Status = "session_expired"
	StatusBlocked        Status = "blocked"
	StatusError          Status = "error"
	StatusUnrecognized   Status = "unrecognized"
)

func (s Status) Valid() bool {
	switch s {
	case StatusSlots, StatusNoSlots, StatusMaybeAvailable, StatusSessionExpired, StatusBlocked, StatusError, StatusUnrecognized:
		return true
	}
	return false
}

// Success reports whether the check itself worked (regardless of availability).
func (s Status) Success() bool {
	return s == StatusSlots || s == StatusNoSlots || s == StatusMaybeAvailable
}

// Refreshable reports whether the extension keeps reloading a tab in this state.
// Used to tell "browser closed" apart from "paused on a login page".
func (s Status) Refreshable() bool {
	return s.Success() || s == StatusError
}

type AlertKind string

const (
	AlertSlots          AlertKind = "slots"
	AlertMaybeAvailable AlertKind = "maybe_available"
	AlertSessionExpired AlertKind = "session_expired"
	AlertBlocked        AlertKind = "blocked"
	AlertFailing        AlertKind = "failing"
	AlertMonitorStale   AlertKind = "monitor_stale"
)

// FailingAlertAfter matches the extension: alert on the third consecutive failed check.
const FailingAlertAfter = 3

// ReappearAfter: a slot unseen for this long counts as new when it shows up again.
const ReappearAfter = 6 * time.Hour

type Slot struct {
	Provider string `json:"provider"`
	Centre   string `json:"centre"`
	Date     string `json:"date"` // YYYY-MM-DD
	Time     string `json:"time,omitempty"`
}

func (s Slot) Key() string {
	return strings.Join([]string{s.Provider, strings.ToLower(s.Centre), s.Date, s.Time}, "|")
}

type Watch struct {
	Label    string
	Provider string // "any" or a provider id
	Centre   string
	Earliest string // YYYY-MM-DD or ""
	Latest   string
	Enabled  bool
}

func (w Watch) Matches(s Slot, today string) bool {
	if !w.Enabled {
		return false
	}
	if w.Provider != "any" && w.Provider != s.Provider {
		return false
	}
	if w.Centre != "" && !strings.Contains(strings.ToLower(s.Centre), strings.ToLower(w.Centre)) {
		return false
	}
	from := today
	if w.Earliest > today {
		from = w.Earliest
	}
	if s.Date < from {
		return false
	}
	if w.Latest != "" && s.Date > w.Latest {
		return false
	}
	return true
}

type Reading struct {
	Status Status
	Detail string
	Slots  []Slot
}

type Prev struct {
	Exists              bool
	Status              Status
	ConsecutiveFailures int
}

// SeenSlot is the stored dedup state for one slot key.
type SeenSlot struct {
	FirstSeen time.Time
	LastSeen  time.Time
}

type Input struct {
	Prev    Prev
	Reading Reading
	Watches []Watch
	// Seen holds stored state for (at least) every key in Reading.Slots.
	Seen map[string]SeenSlot
	Now  time.Time
	// Location decides what "today" is for past-slot filtering.
	Location *time.Location
}

type Alert struct {
	Kind    AlertKind
	Payload map[string]any
}

type SeenUpdate struct {
	Key       string
	FirstSeen time.Time
	LastSeen  time.Time
}

type Output struct {
	Status              Status
	ConsecutiveFailures int
	Alerts              []Alert
	SeenUpdates         []SeenUpdate
}

type QualifiedSlot struct {
	Slot    Slot
	Watches []string
}

// Qualifying returns slots matching at least one enabled watch. With no enabled watches every future slot qualifies.
func Qualifying(slots []Slot, watches []Watch, today string) []QualifiedSlot {
	var enabled []Watch
	for _, w := range watches {
		if w.Enabled {
			enabled = append(enabled, w)
		}
	}
	var out []QualifiedSlot
	for _, s := range slots {
		if len(enabled) == 0 {
			if s.Date >= today {
				out = append(out, QualifiedSlot{Slot: s})
			}
			continue
		}
		var labels []string
		for _, w := range enabled {
			if w.Matches(s, today) {
				labels = append(labels, w.Label)
			}
		}
		if len(labels) > 0 {
			out = append(out, QualifiedSlot{Slot: s, Watches: labels})
		}
	}
	return out
}

func Evaluate(in Input) Output {
	loc := in.Location
	if loc == nil {
		loc = time.UTC
	}
	today := in.Now.In(loc).Format("2006-01-02")
	r := in.Reading
	changed := !in.Prev.Exists || in.Prev.Status != r.Status

	out := Output{Status: r.Status, ConsecutiveFailures: in.Prev.ConsecutiveFailures}
	switch {
	case r.Status.Success():
		out.ConsecutiveFailures = 0
	case r.Status == StatusError:
		out.ConsecutiveFailures++
	}

	switch r.Status {
	case StatusSlots:
		seenThisReading := map[string]bool{}
		var fresh []Slot
		labels := map[string]bool{}
		for _, q := range Qualifying(r.Slots, in.Watches, today) {
			k := q.Slot.Key()
			if seenThisReading[k] {
				continue
			}
			seenThisReading[k] = true
			prev, ok := in.Seen[k]
			isFresh := !ok || in.Now.Sub(prev.LastSeen) >= ReappearAfter
			first := prev.FirstSeen
			if isFresh {
				first = in.Now
				fresh = append(fresh, q.Slot)
				for _, l := range q.Watches {
					labels[l] = true
				}
			}
			out.SeenUpdates = append(out.SeenUpdates, SeenUpdate{Key: k, FirstSeen: first, LastSeen: in.Now})
		}
		if len(fresh) > 0 {
			sort.Slice(fresh, func(i, j int) bool { return fresh[i].Date+fresh[i].Time < fresh[j].Date+fresh[j].Time })
			out.Alerts = append(out.Alerts, Alert{Kind: AlertSlots, Payload: map[string]any{
				"slots":   fresh,
				"watches": sortedKeys(labels),
			}})
		}
	case StatusMaybeAvailable:
		if changed {
			out.Alerts = append(out.Alerts, Alert{Kind: AlertMaybeAvailable, Payload: map[string]any{}})
		}
	case StatusSessionExpired:
		if changed {
			out.Alerts = append(out.Alerts, Alert{Kind: AlertSessionExpired, Payload: map[string]any{}})
		}
	case StatusBlocked:
		if changed {
			out.Alerts = append(out.Alerts, Alert{Kind: AlertBlocked, Payload: map[string]any{}})
		}
	case StatusError:
		if out.ConsecutiveFailures == FailingAlertAfter {
			out.Alerts = append(out.Alerts, Alert{Kind: AlertFailing, Payload: map[string]any{
				"failures": out.ConsecutiveFailures,
				"reason":   r.Detail,
			}})
		}
	}
	return out
}

func sortedKeys(m map[string]bool) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// ValidateSlot checks a slot as received from a client.
func ValidateSlot(s Slot) error {
	if _, err := time.Parse("2006-01-02", s.Date); err != nil {
		return fmt.Errorf("invalid date %q", s.Date)
	}
	if s.Time != "" {
		if _, err := time.Parse("15:04", s.Time); err != nil {
			return fmt.Errorf("invalid time %q", s.Time)
		}
	}
	if s.Centre == "" || len(s.Centre) > 200 {
		return fmt.Errorf("invalid centre")
	}
	return nil
}
