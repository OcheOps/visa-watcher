package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestClientIP(t *testing.T) {
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "10.0.0.5:4321"
	req.Header.Add("X-Forwarded-For", "6.6.6.6, 203.0.113.9")

	if got := (&Server{}).clientIP(req); got != "10.0.0.5" {
		t.Errorf("untrusted proxy: got %s", got)
	}
	if got := (&Server{opts: Options{TrustProxy: true}}).clientIP(req); got != "203.0.113.9" {
		t.Errorf("trusted proxy should use rightmost entry, got %s", got)
	}
	req.Header.Del("X-Forwarded-For")
	if got := (&Server{opts: Options{TrustProxy: true}}).clientIP(req); got != "10.0.0.5" {
		t.Errorf("no header: got %s", got)
	}
}
