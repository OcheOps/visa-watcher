package httpapi

import (
	"context"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/auth"
	"github.com/OcheOps/visa-watcher/internal/store"
)

const (
	webSessionTTL       = 30 * 24 * time.Hour
	extensionSessionTTL = 180 * 24 * time.Hour
)

type ctxKey struct{}

type principal struct {
	Session store.Session
}

func current(r *http.Request) principal { return r.Context().Value(ctxKey{}).(principal) }

func (s *Server) authed(h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || token == "" {
			writeError(w, 401, "unauthorized", "missing bearer token")
			return
		}
		sess, err := s.store.SessionByTokenHash(r.Context(), auth.HashToken(token))
		if err == store.ErrNotFound {
			writeError(w, 401, "unauthorized", "invalid or expired token")
			return
		}
		if err != nil {
			s.internalError(w, r, err)
			return
		}
		h(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, principal{Session: sess})))
	})
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Client   string `json:"client"`
	Name     string `json:"name"`
}

func normaliseEmail(raw string) (string, bool) {
	email := strings.TrimSpace(raw)
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email || len(email) > 254 || !strings.Contains(email[strings.LastIndexByte(email, '@'):], ".") {
		return "", false
	}
	return strings.ToLower(email), true
}

func (c *credentials) clientAndTTL() (string, time.Duration, bool) {
	switch c.Client {
	case "", "web":
		return "web", webSessionTTL, true
	case "extension":
		return "extension", extensionSessionTTL, true
	}
	return "", 0, false
}

type authResponse struct {
	Token     string     `json:"token"`
	ExpiresAt time.Time  `json:"expires_at"`
	User      store.User `json:"user"`
}

func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	if !s.rateLimit(w, r, "register:"+ip, 10, time.Hour) {
		return
	}
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	email, ok := normaliseEmail(in.Email)
	if !ok {
		validationError(w, "a valid email address is required")
		return
	}
	client, ttl, ok := in.clientAndTTL()
	if !ok {
		validationError(w, `client must be "web" or "extension"`)
		return
	}
	hash, err := auth.HashPassword(in.Password)
	if err == auth.ErrBadPassword {
		validationError(w, err.Error())
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	user, err := s.store.CreateUser(r.Context(), email, hash, ip)
	if err == store.ErrEmailTaken {
		writeError(w, 409, "email_taken", "an account with this email already exists")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	s.issueSession(w, r, user, client, in.Name, ttl, 201)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	ip := s.clientIP(r)
	if !s.rateLimit(w, r, "login:"+ip, 20, 15*time.Minute) {
		return
	}
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	client, ttl, ok := in.clientAndTTL()
	if !ok {
		validationError(w, `client must be "web" or "extension"`)
		return
	}
	email, _ := normaliseEmail(in.Email)
	if email != "" && !s.rateLimit(w, r, "login-email:"+email, 10, 15*time.Minute) {
		return
	}
	var user *store.User
	var hash *string
	if email != "" {
		var err error
		if user, hash, err = s.store.CredentialsByEmail(r.Context(), email); err != nil {
			s.internalError(w, r, err)
			return
		}
	}
	if !auth.CheckPasswordOrDummy(hash, in.Password) {
		s.store.Audit(r.Context(), nil, "user.login_failed", map[string]any{"email": email}, ip) //nolint:errcheck
		writeError(w, 401, "invalid_credentials", "email or password is incorrect")
		return
	}
	s.store.Audit(r.Context(), &user.ID, "user.login", map[string]any{"client": client}, ip) //nolint:errcheck
	s.issueSession(w, r, *user, client, in.Name, ttl, 200)
}

func (s *Server) issueSession(w http.ResponseWriter, r *http.Request, user store.User, client, name string, ttl time.Duration, status int) {
	if len(name) > 100 {
		name = name[:100]
	}
	token, hash := auth.NewToken()
	sess, err := s.store.CreateSession(r.Context(), user.ID, hash, client, name, ttl)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, status, authResponse{Token: token, ExpiresAt: sess.ExpiresAt, User: user})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	p := current(r)
	if err := s.store.RevokeSession(r.Context(), p.Session.UserID, p.Session.ID); err != nil && err != store.ErrNotFound {
		s.internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	p := current(r)
	user, err := s.store.UserByID(r.Context(), p.Session.UserID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"user": user, "session": map[string]any{"id": p.Session.ID, "client": p.Session.Client, "expires_at": p.Session.ExpiresAt}})
}

func (s *Server) listSessions(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListSessions(r.Context(), current(r).Session.UserID)
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"sessions": nonNil(list)})
}

func (s *Server) revokeSession(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	userID := current(r).Session.UserID
	if !store.ValidUUID(id) {
		writeError(w, 404, "not_found", "session not found")
		return
	}
	err := s.store.RevokeSession(r.Context(), userID, id)
	if err == store.ErrNotFound {
		writeError(w, 404, "not_found", "session not found")
		return
	}
	if err != nil {
		s.internalError(w, r, err)
		return
	}
	s.store.Audit(r.Context(), &userID, "session.revoke", map[string]any{"session_id": id}, s.clientIP(r)) //nolint:errcheck
	w.WriteHeader(http.StatusNoContent)
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}
