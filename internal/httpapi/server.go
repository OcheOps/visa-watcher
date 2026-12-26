// Package httpapi is the REST API used by the extension (and later the web dashboard).
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/obs"
	"github.com/OcheOps/visa-watcher/internal/queue"
	"github.com/OcheOps/visa-watcher/internal/ratelimit"
	"github.com/OcheOps/visa-watcher/internal/store"
)

type Options struct {
	TrustProxy          bool
	CORSOrigins         []string
	Location            *time.Location
	TelegramBotUsername string
	// Now is overridable for tests.
	Now func() time.Time
}

type Server struct {
	store   *store.Store
	limiter *ratelimit.Limiter
	queue   *queue.Queue
	log     *slog.Logger
	opts    Options
}

func New(st *store.Store, limiter *ratelimit.Limiter, q *queue.Queue, log *slog.Logger, opts Options) *Server {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Location == nil {
		opts.Location = time.UTC
	}
	return &Server{store: st, limiter: limiter, queue: q, log: log, opts: opts}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /readyz", s.ready)

	mux.HandleFunc("POST /v1/auth/register", s.register)
	mux.HandleFunc("POST /v1/auth/login", s.login)
	mux.Handle("POST /v1/auth/logout", s.authed(s.logout))
	mux.Handle("GET /v1/me", s.authed(s.me))
	mux.Handle("GET /v1/sessions", s.authed(s.listSessions))
	mux.Handle("DELETE /v1/sessions/{id}", s.authed(s.revokeSession))

	mux.Handle("GET /v1/watchlists", s.authed(s.listWatchlists))
	mux.Handle("POST /v1/watchlists", s.authed(s.createWatchlist))
	mux.Handle("GET /v1/watchlists/{id}", s.authed(s.getWatchlist))
	mux.Handle("PUT /v1/watchlists/{id}", s.authed(s.replaceWatchlist))
	mux.Handle("DELETE /v1/watchlists/{id}", s.authed(s.deleteWatchlist))

	mux.Handle("POST /v1/readings", s.authed(s.postReading))
	mux.Handle("GET /v1/monitors", s.authed(s.listMonitors))
	mux.Handle("GET /v1/alerts", s.authed(s.listAlerts))

	mux.Handle("GET /v1/channels", s.authed(s.listChannels))
	mux.Handle("PATCH /v1/channels/{id}", s.authed(s.patchChannel))
	mux.Handle("DELETE /v1/channels/{id}", s.authed(s.deleteChannel))
	mux.Handle("POST /v1/channels/telegram/link", s.authed(s.telegramLink))

	return s.recover(s.observe(s.cors(mux)))
}

func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if err := s.store.Ping(ctx); err != nil {
		writeError(w, 503, "not_ready", "database unavailable")
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ready"})
}

// ---- middleware ----

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (s *Server) observe(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		route := r.Pattern
		if route == "" {
			route = "unmatched"
		}
		obs.HTTPRequests.WithLabelValues(route, strconv.Itoa(sw.status)).Inc()
		obs.HTTPDuration.WithLabelValues(route).Observe(time.Since(start).Seconds())
		s.log.Info("request", "method", r.Method, "route", route, "status", sw.status, "duration_ms", time.Since(start).Milliseconds())
	})
}

func (s *Server) recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				s.log.Error("panic", "err", v, "stack", string(debug.Stack()))
				writeError(w, 500, "internal", "internal error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (s *Server) cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && slices.Contains(s.opts.CORSOrigins, origin) {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			h.Set("Access-Control-Max-Age", "600")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// clientIP returns the caller's address. Behind a trusted proxy (TRUST_PROXY) it uses the rightmost
// X-Forwarded-For entry: the one our proxy appended. Entries to its left are client-controlled.
func (s *Server) clientIP(r *http.Request) string {
	if s.opts.TrustProxy {
		if xff := r.Header.Values("X-Forwarded-For"); len(xff) > 0 {
			parts := strings.Split(xff[len(xff)-1], ",")
			if ip := strings.TrimSpace(parts[len(parts)-1]); ip != "" {
				return ip
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// rateLimit returns false (and writes 429) when over limit. Redis outages fail open so alerts keep flowing.
func (s *Server) rateLimit(w http.ResponseWriter, r *http.Request, key string, limit int, window time.Duration) bool {
	ok, err := s.limiter.Allow(r.Context(), key, limit, window)
	if err != nil {
		s.log.Warn("rate limiter unavailable", "err", err)
		return true
	}
	if !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(window.Seconds())))
		writeError(w, 429, "rate_limited", "too many requests")
		return false
	}
	return true
}

// ---- JSON helpers ----

type apiError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v) //nolint:errcheck
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]apiError{"error": {Code: code, Message: msg}})
}

func (s *Server) internalError(w http.ResponseWriter, r *http.Request, err error) {
	s.log.Error("handler error", "route", r.Pattern, "err", err)
	writeError(w, 500, "internal", "internal error")
}

const maxBody = 256 << 10

func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		writeError(w, 400, "bad_request", "invalid JSON: "+jsonErrorMessage(err))
		return false
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		writeError(w, 400, "bad_request", "body must contain a single JSON object")
		return false
	}
	return true
}

func jsonErrorMessage(err error) string {
	var syntax *json.SyntaxError
	var typ *json.UnmarshalTypeError
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &syntax):
		return fmt.Sprintf("syntax error at byte %d", syntax.Offset)
	case errors.As(err, &typ):
		return fmt.Sprintf("field %q has the wrong type", typ.Field)
	case errors.As(err, &tooBig):
		return "body too large"
	case strings.HasPrefix(err.Error(), "json: unknown field"):
		return strings.TrimPrefix(err.Error(), "json: ")
	case errors.Is(err, io.EOF):
		return "empty body"
	}
	return "malformed body"
}

func validationError(w http.ResponseWriter, msg string) {
	writeError(w, 422, "validation", msg)
}
