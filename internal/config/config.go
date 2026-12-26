package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	DatabaseURL    string
	RedisURL       string
	RedisPrefix    string
	HTTPAddr       string
	MetricsAddr    string
	LogLevel       string
	MigrateOnStart bool
	TrustProxy     bool
	CORSOrigins    []string
	Location       *time.Location

	SMTPHost     string
	SMTPPort     int
	SMTPUsername string
	SMTPPassword string
	EmailFrom    string

	TelegramBotToken    string
	TelegramBotUsername string
	TelegramAPIBase     string

	ReadingRetention time.Duration
	StaleGrace       time.Duration
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return def
}

func Load() (Config, error) {
	c := Config{
		DatabaseURL:         env("DATABASE_URL", "postgres://visawatcher:visawatcher@localhost:5432/visawatcher?sslmode=disable"),
		RedisURL:            env("REDIS_URL", "redis://localhost:6379/0"),
		RedisPrefix:         env("REDIS_PREFIX", "vw:"),
		HTTPAddr:            env("HTTP_ADDR", ":8080"),
		MetricsAddr:         env("METRICS_ADDR", ":9090"),
		LogLevel:            env("LOG_LEVEL", "info"),
		SMTPHost:            env("SMTP_HOST", ""),
		SMTPUsername:        env("SMTP_USERNAME", ""),
		SMTPPassword:        env("SMTP_PASSWORD", ""),
		EmailFrom:           env("EMAIL_FROM", "Visa Watcher <alerts@localhost>"),
		TelegramBotToken:    env("TELEGRAM_BOT_TOKEN", ""),
		TelegramBotUsername: env("TELEGRAM_BOT_USERNAME", ""),
		TelegramAPIBase:     env("TELEGRAM_API_BASE", "https://api.telegram.org"),
	}
	var err error
	if c.MigrateOnStart, err = strconv.ParseBool(env("MIGRATE_ON_START", "true")); err != nil {
		return c, fmt.Errorf("MIGRATE_ON_START: %w", err)
	}
	if c.TrustProxy, err = strconv.ParseBool(env("TRUST_PROXY", "false")); err != nil {
		return c, fmt.Errorf("TRUST_PROXY: %w", err)
	}
	if c.SMTPPort, err = strconv.Atoi(env("SMTP_PORT", "587")); err != nil {
		return c, fmt.Errorf("SMTP_PORT: %w", err)
	}
	if c.Location, err = time.LoadLocation(env("DEFAULT_TIMEZONE", "Africa/Lagos")); err != nil {
		return c, fmt.Errorf("DEFAULT_TIMEZONE: %w", err)
	}
	if c.ReadingRetention, err = time.ParseDuration(env("READING_RETENTION", "2160h")); err != nil {
		return c, fmt.Errorf("READING_RETENTION: %w", err)
	}
	if c.StaleGrace, err = time.ParseDuration(env("STALE_GRACE", "15m")); err != nil {
		return c, fmt.Errorf("STALE_GRACE: %w", err)
	}
	for _, o := range strings.Split(env("CORS_ORIGINS", ""), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.CORSOrigins = append(c.CORSOrigins, o)
		}
	}
	return c, nil
}
