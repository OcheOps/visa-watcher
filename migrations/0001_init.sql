CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;

CREATE TABLE users (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email         public.citext NOT NULL UNIQUE,
    password_hash text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per signed-in client. Extensions are long-lived sessions with client = 'extension'.
CREATE TABLE sessions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    token_hash   bytea NOT NULL UNIQUE,
    client       text NOT NULL CHECK (client IN ('web', 'extension')),
    name         text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE watchlists (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    label      text NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
    provider   text NOT NULL CHECK (provider IN ('any', 'vfs', 'tlscontact', 'generic')),
    centre     text CHECK (centre IS NULL OR length(centre) <= 100),
    earliest   date,
    latest     date,
    enabled    boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (earliest IS NULL OR latest IS NULL OR earliest <= latest)
);
CREATE INDEX watchlists_user_idx ON watchlists (user_id);

-- A portal being watched from one extension session.
CREATE TABLE monitors (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    session_id           uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
    provider             text NOT NULL,
    host                 text NOT NULL,
    url                  text NOT NULL,
    status               text NOT NULL,
    detail               text,
    consecutive_failures integer NOT NULL DEFAULT 0,
    checked_at           timestamptz NOT NULL,
    next_check_at        timestamptz,
    stale_alerted_at     timestamptz,
    UNIQUE (session_id, provider, host)
);
CREATE INDEX monitors_user_idx ON monitors (user_id);
CREATE INDEX monitors_next_check_idx ON monitors (next_check_at) WHERE next_check_at IS NOT NULL;

-- Audit trail of every check the extension reported.
CREATE TABLE readings (
    id                bigserial PRIMARY KEY,
    user_id           uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    monitor_id        uuid NOT NULL REFERENCES monitors ON DELETE CASCADE,
    client_reading_id uuid NOT NULL,
    status            text NOT NULL,
    detail            text,
    slots             jsonb NOT NULL DEFAULT '[]',
    observed_at       timestamptz NOT NULL,
    received_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (monitor_id, client_reading_id)
);
CREATE INDEX readings_received_idx ON readings (received_at);

CREATE TABLE seen_slots (
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    slot_key   text NOT NULL,
    first_seen timestamptz NOT NULL,
    last_seen  timestamptz NOT NULL,
    PRIMARY KEY (user_id, slot_key)
);

CREATE TABLE alerts (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    monitor_id uuid REFERENCES monitors ON DELETE SET NULL,
    kind       text NOT NULL,
    dedup_key  text NOT NULL,
    payload    jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, dedup_key)
);
CREATE INDEX alerts_user_created_idx ON alerts (user_id, created_at DESC);

CREATE TABLE channels (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('email', 'telegram')),
    target     text NOT NULL,
    enabled    boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, kind)
);

-- One row per (alert, channel). The unique constraint plus claim-by-update makes delivery idempotent.
CREATE TABLE deliveries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_id        uuid NOT NULL REFERENCES alerts ON DELETE CASCADE,
    channel_id      uuid NOT NULL REFERENCES channels ON DELETE CASCADE,
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'dead')),
    attempts        integer NOT NULL DEFAULT 0,
    last_error      text,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    locked_until    timestamptz,
    sent_at         timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (alert_id, channel_id)
);
CREATE INDEX deliveries_due_idx ON deliveries (next_attempt_at) WHERE status IN ('pending', 'failed', 'sending');

CREATE TABLE telegram_link_codes (
    code       text PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE audit_log (
    id         bigserial PRIMARY KEY,
    user_id    uuid REFERENCES users ON DELETE SET NULL,
    action     text NOT NULL,
    details    jsonb NOT NULL DEFAULT '{}',
    ip         text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_user_idx ON audit_log (user_id, created_at DESC);
