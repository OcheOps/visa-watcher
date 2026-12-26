// Package notifications turns alerts into messages and delivers them over email and Telegram.
package notifications

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/detection"
)

type Message struct {
	Subject string
	Text    string
}

type alertPayload struct {
	Provider      string           `json:"provider"`
	Host          string           `json:"host"`
	URL           string           `json:"url"`
	Slots         []detection.Slot `json:"slots"`
	Watches       []string         `json:"watches"`
	Failures      int              `json:"failures"`
	Reason        string           `json:"reason"`
	LastCheckedAt string           `json:"last_checked_at"`
}

var providerNames = map[string]string{
	"vfs":        "VFS Global",
	"tlscontact": "TLScontact",
	"generic":    "US visa portal",
}

func providerName(id, host string) string {
	if n, ok := providerNames[id]; ok {
		return n
	}
	return host
}

const maxListedSlots = 10

// Format renders an alert for humans. Output is plain text: safe for email bodies and Telegram (no parse mode).
func Format(kind string, raw json.RawMessage, loc *time.Location) (Message, error) {
	var p alertPayload
	if err := json.Unmarshal(raw, &p); err != nil {
		return Message{}, fmt.Errorf("decode payload: %w", err)
	}
	name := providerName(p.Provider, p.Host)
	footer := "\n\nVisa Watcher only alerts you — it never books for you. Open the portal to book."
	if p.URL != "" {
		footer = "\n\nPortal: " + p.URL + footer
	}

	switch detection.AlertKind(kind) {
	case detection.AlertSlots:
		if len(p.Slots) == 0 {
			return Message{}, fmt.Errorf("slots alert without slots")
		}
		first := p.Slots[0]
		var b strings.Builder
		fmt.Fprintf(&b, "New appointment slot(s) on %s:\n", name)
		for i, s := range p.Slots {
			if i == maxListedSlots {
				fmt.Fprintf(&b, "  …and %d more\n", len(p.Slots)-maxListedSlots)
				break
			}
			fmt.Fprintf(&b, "  • %s — %s\n", s.Centre, slotWhen(s))
		}
		if len(p.Watches) > 0 {
			fmt.Fprintf(&b, "\nMatches your watch: %s", strings.Join(p.Watches, ", "))
		}
		return Message{
			Subject: fmt.Sprintf("Visa slot available: %s %s", first.Centre, slotWhen(first)),
			Text:    b.String() + footer,
		}, nil
	case detection.AlertMaybeAvailable:
		return Message{
			Subject: "Visa slot may be available on " + name,
			Text:    fmt.Sprintf("The \"no appointments\" message disappeared on %s, but the exact dates couldn't be read. Check the page now.", name) + footer,
		}, nil
	case detection.AlertSessionExpired:
		return Message{
			Subject: "Log in again: " + name,
			Text:    fmt.Sprintf("Your session on %s expired. Monitoring is paused for that tab until you log back in.", name) + footer,
		}, nil
	case detection.AlertBlocked:
		return Message{
			Subject: "Action needed: " + name,
			Text:    fmt.Sprintf("%s is showing a CAPTCHA or security check. Complete it in your browser; monitoring is paused until you do.", name) + footer,
		}, nil
	case detection.AlertFailing:
		return Message{
			Subject: "Monitoring problem on " + name,
			Text:    fmt.Sprintf("%d checks in a row failed on %s (%s). The extension is backing off and will keep retrying.", p.Failures, name, p.Reason) + footer,
		}, nil
	case detection.AlertMonitorStale:
		when := p.LastCheckedAt
		if t, err := time.Parse(time.RFC3339, p.LastCheckedAt); err == nil {
			when = t.In(loc).Format("Mon 2 Jan 15:04 MST")
		}
		return Message{
			Subject: "Monitoring stopped: " + name,
			Text: fmt.Sprintf("Your browser hasn't checked %s since %s. Is the browser open with the appointment page loaded?\n\n"+
				"You won't get slot alerts for this portal until it reports again.", name, when) + footer,
		}, nil
	}
	return Message{}, fmt.Errorf("unknown alert kind %q", kind)
}

func slotWhen(s detection.Slot) string {
	d, err := time.Parse("2006-01-02", s.Date)
	when := s.Date
	if err == nil {
		when = d.Format("Mon 2 Jan 2006")
	}
	if s.Time != "" {
		when += " " + s.Time
	}
	return when
}
