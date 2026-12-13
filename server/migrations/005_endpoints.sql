-- API endpoint checks: each site can have endpoints checked on the site's schedule.
-- A site is down when its page check or any enabled endpoint is down.

ALTER TABLE sites
  -- Whether the site's own address is checked; turn off for API-only sites
  ADD COLUMN check_page  boolean NOT NULL DEFAULT true,
  -- State of the page check alone. sites.status is now the combined state.
  ADD COLUMN page_status text    NOT NULL DEFAULT 'unknown' CHECK (page_status IN ('unknown', 'up', 'down'));
UPDATE sites SET page_status = status;

CREATE TABLE endpoints (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id              uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name                 text        NOT NULL,
  method               text        NOT NULL DEFAULT 'GET' CHECK (method IN ('GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE')),
  url                  text        NOT NULL,
  -- {"Authorization": "Bearer ..."}; values are never sent back to the dashboard in full
  headers              jsonb       NOT NULL DEFAULT '{}',
  body                 text,
  expected_status      integer              CHECK (expected_status BETWEEN 100 AND 599),
  -- JSON checks, one per entry, e.g. "items.length > 0", "status == \"ok\"", "data.user.id exists"
  assertions           jsonb       NOT NULL DEFAULT '[]',
  max_response_ms      integer              CHECK (max_response_ms BETWEEN 50 AND 60000),
  enabled              boolean     NOT NULL DEFAULT true,

  -- Runtime state maintained by the checker
  status               text        NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'up', 'down')),
  consecutive_failures integer     NOT NULL DEFAULT 0,
  last_checked_at      timestamptz,
  last_status_code     integer,
  last_response_ms     integer,
  last_error           text,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX endpoints_site_idx ON endpoints (site_id, created_at);

CREATE TABLE endpoint_checks (
  id          bigserial   PRIMARY KEY,
  endpoint_id uuid        NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  checked_at  timestamptz NOT NULL DEFAULT now(),
  ok          boolean     NOT NULL,
  status_code integer,
  response_ms integer,
  error       text
);
CREATE INDEX endpoint_checks_time_idx ON endpoint_checks (endpoint_id, checked_at DESC);
