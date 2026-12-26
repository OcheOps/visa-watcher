// Package obs sets up structured logging and Prometheus metrics shared by all services.
package obs

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promauto"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

func NewLogger(level, service string) *slog.Logger {
	var l slog.Level
	if err := l.UnmarshalText([]byte(level)); err != nil {
		l = slog.LevelInfo
	}
	return slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: l})).With("service", service)
}

var (
	HTTPRequests = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "vw_http_requests_total", Help: "HTTP requests by route and status.",
	}, []string{"route", "status"})
	HTTPDuration = promauto.NewHistogramVec(prometheus.HistogramOpts{
		Name: "vw_http_request_duration_seconds", Help: "HTTP request latency.", Buckets: prometheus.DefBuckets,
	}, []string{"route"})
	Readings = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "vw_readings_total", Help: "Extension readings received, by provider and status.",
	}, []string{"provider", "status"})
	Alerts = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "vw_alerts_total", Help: "Alerts raised, by kind.",
	}, []string{"kind"})
	Deliveries = promauto.NewCounterVec(prometheus.CounterOpts{
		Name: "vw_deliveries_total", Help: "Notification delivery attempts, by channel and result.",
	}, []string{"channel", "result"})
	StaleMonitors = promauto.NewCounter(prometheus.CounterOpts{
		Name: "vw_stale_monitors_total", Help: "Monitors flagged as no longer reporting.",
	})
)

// ServeMetrics runs a /metrics endpoint until ctx is cancelled.
func ServeMetrics(ctx context.Context, addr string, log *slog.Logger) {
	mux := http.NewServeMux()
	mux.Handle("GET /metrics", promhttp.Handler())
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) }) //nolint:errcheck
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		srv.Shutdown(shutdownCtx) //nolint:errcheck
	}()
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("metrics server", "err", err)
	}
}
