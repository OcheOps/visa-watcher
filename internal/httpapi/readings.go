package httpapi

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/detection"
	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/store"
)

type readingBody struct {
	ClientReadingID string           `json:"client_reading_id"`
	Provider        string           `json:"provider"`
	URL             string           `json:"url"`
	Status          string           `json:"status"`
	Detail          string           `json:"detail"`
	Slots           []detection.Slot `json:"slots"`
	ObservedAt      *time.Time       `json:"observed_at"`
	NextCheckAt     *time.Time       `json:"next_check_at"`
}

const maxSlotsPerReading = 500

// providerHostOK mirrors the extension's adapter matching, so a session can't file readings for arbitrary hosts.
func providerHostOK(provider, host string) bool {
	switch provider {
	case "vfs":
		return host == "visa.vfsglobal.com"
	case "tlscontact":
		return host == "tlscontact.com" || strings.HasSuffix(host, ".tlscontact.com")
	case "generic":
		return host == "ais.usvisa-info.com"
	}
	return false
}

func (s *Server) postReading(w http.ResponseWriter, r *http.Request) {
	p := current(r)
	if p.Session.Client != "extension" {
		writeError(w, 403, "forbidden", "only extension sessions can submit readings")
		return
	}
	if !s.rateLimit(w, r, "readings:"+p.Session.ID, 600, time.Hour) {
		return
	}
	var body readingBody
	if !readJSON(w, r, &body) {
		return
	}

	if !store.ValidUUID(body.ClientReadingID) {
		validationError(w, "client_reading_id must be a UUID")
		return
	}
	u, err := url.Parse(body.URL)
	if err != nil || u.Scheme != "https" || len(body.URL) > 2048 {
		validationError(w, "url must be an https URL")
		return
	}
	host := strings.ToLower(u.Hostname())
	if !providerHostOK(body.Provider, host) {
		validationError(w, "provider and url host do not match a supported portal")
		return
	}
	status := detection.Status(body.Status)
	if !status.Valid() {
		validationError(w, "unknown status")
		return
	}
	if len(body.Detail) > 200 {
		body.Detail = body.Detail[:200]
	}
	if status != detection.StatusSlots && len(body.Slots) > 0 {
		validationError(w, "slots are only allowed with status \"slots\"")
		return
	}
	if status == detection.StatusSlots && len(body.Slots) == 0 {
		validationError(w, "status \"slots\" requires at least one slot")
		return
	}
	if len(body.Slots) > maxSlotsPerReading {
		validationError(w, "too many slots")
		return
	}
	for i := range body.Slots {
		sl := &body.Slots[i]
		sl.Centre = strings.TrimSpace(sl.Centre)
		if sl.Provider == "" {
			sl.Provider = body.Provider
		}
		if sl.Provider != body.Provider {
			validationError(w, "slot provider must match reading provider")
			return
		}
		if err := detection.ValidateSlot(*sl); err != nil {
			validationError(w, "slot: "+err.Error())
			return
		}
	}

	now := s.opts.Now()
	// Trust the client clock only within reason; queued readings may arrive late.
	observed := now
	if body.ObservedAt != nil && body.ObservedAt.After(now.Add(-24*time.Hour)) && body.ObservedAt.Before(now.Add(5*time.Minute)) {
		observed = *body.ObservedAt
	}
	next := body.NextCheckAt
	if next != nil {
		if maxNext := now.Add(2 * time.Hour); next.After(maxNext) {
			next = &maxNext
		}
	}

	res, err := s.store.ApplyReading(r.Context(), store.ApplyReadingParams{
		UserID:          p.Session.UserID,
		SessionID:       p.Session.ID,
		ClientReadingID: body.ClientReadingID,
		Provider:        body.Provider,
		Host:            host,
		URL:             body.URL,
		Reading:         detection.Reading{Status: status, Detail: body.Detail, Slots: body.Slots},
		ObservedAt:      observed,
		NextCheckAt:     next,
		Now:             now,
		Location:        s.opts.Location,
	})
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	if !res.Duplicate {
		obs.Readings.WithLabelValues(body.Provider, body.Status).Inc()
		for _, a := range res.Alerts {
			obs.Alerts.WithLabelValues(string(a.Kind)).Inc()
		}
	}
	if len(res.DeliveryIDs) > 0 {
		// The notifier's sweep picks these up if Redis is down, so don't fail the request.
		if err := s.queue.Enqueue(r.Context(), res.DeliveryIDs...); err != nil {
			s.log.Warn("enqueue deliveries", "err", err, "count", len(res.DeliveryIDs))
		}
	}

	kinds := make([]string, 0, len(res.Alerts))
	for _, a := range res.Alerts {
		kinds = append(kinds, string(a.Kind))
	}
	status200 := 202
	if res.Duplicate {
		status200 = 200
	}
	writeJSON(w, status200, map[string]any{"monitor_id": res.MonitorID, "duplicate": res.Duplicate, "alerts": kinds})
}
