package httpapi

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/auth"
	"github.com/OcheOps/visa-watcher/internal/store"
)

var validProviders = map[string]bool{"any": true, "vfs": true, "tlscontact": true, "generic": true}

type watchlistBody struct {
	Label    string  `json:"label"`
	Provider string  `json:"provider"`
	Centre   *string `json:"centre"`
	Earliest *string `json:"earliest"`
	Latest   *string `json:"latest"`
	Enabled  *bool   `json:"enabled"`
}

func emptyToNil(p *string) *string {
	if p == nil {
		return nil
	}
	v := strings.TrimSpace(*p)
	if v == "" {
		return nil
	}
	return &v
}

func (b watchlistBody) validate() (store.WatchlistInput, string) {
	in := store.WatchlistInput{
		Label:    strings.TrimSpace(b.Label),
		Provider: b.Provider,
		Centre:   emptyToNil(b.Centre),
		Earliest: emptyToNil(b.Earliest),
		Latest:   emptyToNil(b.Latest),
		Enabled:  b.Enabled == nil || *b.Enabled,
	}
	if in.Provider == "" {
		in.Provider = "any"
	}
	if in.Label == "" || len(in.Label) > 100 {
		return in, "label is required (max 100 characters)"
	}
	if !validProviders[in.Provider] {
		return in, "provider must be one of any, vfs, tlscontact, generic"
	}
	if in.Centre != nil && len(*in.Centre) > 100 {
		return in, "centre is too long (max 100 characters)"
	}
	for name, d := range map[string]*string{"earliest": in.Earliest, "latest": in.Latest} {
		if d != nil {
			if _, err := time.Parse("2006-01-02", *d); err != nil {
				return in, name + " must be a date in YYYY-MM-DD format"
			}
		}
	}
	if in.Earliest != nil && in.Latest != nil && *in.Earliest > *in.Latest {
		return in, "earliest must be on or before latest"
	}
	return in, ""
}

const maxWatchlists = 50

func (s *Server) listWatchlists(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListWatchlists(r.Context(), current(r).Session.UserID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"watchlists": nonNil(list)})
}

func (s *Server) createWatchlist(w http.ResponseWriter, r *http.Request) {
	userID := current(r).Session.UserID
	var body watchlistBody
	if !readJSON(w, r, &body) {
		return
	}
	in, msg := body.validate()
	if msg != "" {
		validationError(w, msg)
		return
	}
	existing, err := s.store.ListWatchlists(r.Context(), userID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	if len(existing) >= maxWatchlists {
		validationError(w, "watchlist limit reached")
		return
	}
	wl, err := s.store.CreateWatchlist(r.Context(), userID, in)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 201, wl)
}

func (s *Server) getWatchlist(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	wl, err := s.store.GetWatchlist(r.Context(), current(r).Session.UserID, id)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, wl)
}

func (s *Server) replaceWatchlist(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	var body watchlistBody
	if !readJSON(w, r, &body) {
		return
	}
	in, msg := body.validate()
	if msg != "" {
		validationError(w, msg)
		return
	}
	wl, err := s.store.ReplaceWatchlist(r.Context(), current(r).Session.UserID, id, in)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, wl)
}

func (s *Server) deleteWatchlist(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	err := s.store.DeleteWatchlist(r.Context(), current(r).Session.UserID, id)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "watchlist not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) listMonitors(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListMonitors(r.Context(), current(r).Session.UserID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"monitors": nonNil(list)})
}

func (s *Server) listAlerts(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 200 {
			validationError(w, "limit must be between 1 and 200")
			return
		}
		limit = n
	}
	var before *time.Time
	if v := r.URL.Query().Get("before"); v != "" {
		t, err := time.Parse(time.RFC3339Nano, v)
		if err != nil {
			validationError(w, "before must be an RFC 3339 timestamp")
			return
		}
		before = &t
	}
	list, err := s.store.ListAlerts(r.Context(), current(r).Session.UserID, limit, before)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"alerts": nonNil(list)})
}

func (s *Server) listChannels(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListChannels(r.Context(), current(r).Session.UserID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"channels": nonNil(list), "telegram_available": s.opts.TelegramBotUsername != ""})
}

func (s *Server) patchChannel(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "channel not found")
		return
	}
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	if body.Enabled == nil {
		validationError(w, "enabled is required")
		return
	}
	c, err := s.store.SetChannelEnabled(r.Context(), current(r).Session.UserID, id, *body.Enabled)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "channel not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, c)
}

func (s *Server) deleteChannel(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	userID := current(r).Session.UserID
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "channel not found")
		return
	}
	err := s.store.DeleteChannel(r.Context(), userID, id)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "channel not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	s.store.Audit(r.Context(), &userID, "channel.delete", map[string]any{"channel_id": id}, s.clientIP(r)) //nolint:errcheck
	w.WriteHeader(http.StatusNoContent)
}

const telegramLinkTTL = 15 * time.Minute

func (s *Server) telegramLink(w http.ResponseWriter, r *http.Request) {
	if s.opts.TelegramBotUsername == "" {
		writeError(w, 503, "telegram_unavailable", "Telegram alerts are not configured on this server")
		return
	}
	userID := current(r).Session.UserID
	if !s.rateLimit(w, r, "tglink:"+userID, 10, time.Hour) {
		return
	}
	code := auth.RandomString(18)
	exp, err := s.store.CreateTelegramLinkCode(r.Context(), userID, code, telegramLinkTTL)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 201, map[string]any{
		"code":       code,
		"url":        "https://t.me/" + s.opts.TelegramBotUsername + "?start=" + code,
		"expires_at": exp,
	})
}
