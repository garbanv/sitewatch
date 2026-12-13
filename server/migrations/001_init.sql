CREATE TABLE sites (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   text        NOT NULL,
  url                    text        NOT NULL,
  -- Identifies the site in the browser snippet. Not a secret: it is visible in page source.
  public_key             text        NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  enabled                boolean     NOT NULL DEFAULT true,
  check_interval_seconds integer     NOT NULL DEFAULT 60    CHECK (check_interval_seconds BETWEEN 15 AND 86400),
  timeout_ms             integer     NOT NULL DEFAULT 10000 CHECK (timeout_ms BETWEEN 1000 AND 60000),
  expected_status        integer              CHECK (expected_status BETWEEN 100 AND 599),
  keyword                text,
  lcp_threshold_ms       integer     NOT NULL DEFAULT 4000  CHECK (lcp_threshold_ms BETWEEN 500 AND 30000),

  -- Runtime state maintained by the checker
  status                 text        NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'up', 'down')),
  perf_state             text        NOT NULL DEFAULT 'ok'      CHECK (perf_state IN ('ok', 'slow')),
  consecutive_failures   integer     NOT NULL DEFAULT 0,
  last_checked_at        timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE checks (
  id          bigserial PRIMARY KEY,
  site_id     uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  checked_at  timestamptz NOT NULL DEFAULT now(),
  ok          boolean     NOT NULL,
  status_code integer,
  response_ms integer,
  error       text
);
CREATE INDEX checks_site_time_idx ON checks (site_id, checked_at DESC);

CREATE TABLE incidents (
  id          bigserial PRIMARY KEY,
  site_id     uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  started_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  reason      text
);
CREATE INDEX incidents_site_idx ON incidents (site_id, started_at DESC);
-- At most one open incident per site
CREATE UNIQUE INDEX incidents_one_open_per_site ON incidents (site_id) WHERE resolved_at IS NULL;

-- Real user monitoring: one row per page view
CREATE TABLE rum_events (
  id          bigserial PRIMARY KEY,
  site_id     uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  received_at timestamptz NOT NULL DEFAULT now(),
  path        text        NOT NULL,
  device      text        NOT NULL DEFAULT 'desktop',
  ttfb_ms     integer,
  fcp_ms      integer,
  lcp_ms      integer,
  inp_ms      integer,
  load_ms     integer,
  cls         real
);
CREATE INDEX rum_site_time_idx ON rum_events (site_id, received_at DESC);

-- Browser JS errors: one row per occurrence, grouped by fingerprint at query time
CREATE TABLE error_events (
  id          bigserial PRIMARY KEY,
  site_id     uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  received_at timestamptz NOT NULL DEFAULT now(),
  fingerprint text        NOT NULL,
  message     text        NOT NULL,
  stack       text,
  page_url    text,
  user_agent  text
);
CREATE INDEX errors_site_time_idx ON error_events (site_id, received_at DESC);
CREATE INDEX errors_site_fingerprint_idx ON error_events (site_id, fingerprint, received_at DESC);
