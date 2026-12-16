-- More addresses per site, and collections of pages (blog posts, articles…) read from a sitemap
-- or feed. Like endpoints, both count toward the site's status: the site is down while any
-- enabled page or collection is down.

-- ---- pages: extra addresses checked like the site's own page --------------------------------

CREATE TABLE pages (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id              uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name                 text        NOT NULL,
  url                  text        NOT NULL,
  expected_status      integer              CHECK (expected_status BETWEEN 100 AND 599),
  keyword              text                 CHECK (char_length(keyword) <= 300),
  browser_check        boolean     NOT NULL DEFAULT false,
  wait_for_selector    text                 CHECK (char_length(wait_for_selector) <= 300),
  fail_on_page_errors  boolean     NOT NULL DEFAULT false,
  enabled              boolean     NOT NULL DEFAULT true,

  status               text        NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'up', 'down')),
  consecutive_failures integer     NOT NULL DEFAULT 0,
  last_checked_at      timestamptz,
  last_status_code     integer,
  last_response_ms     integer,
  last_error           text,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pages_site_idx ON pages (site_id, created_at);

CREATE TABLE page_checks (
  id          bigserial   PRIMARY KEY,
  page_id     uuid        NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  checked_at  timestamptz NOT NULL DEFAULT now(),
  ok          boolean     NOT NULL,
  status_code integer,
  response_ms integer,
  error       text,
  details     jsonb,
  redirect_ms integer,
  dns_ms      integer,
  connect_ms  integer,
  tls_ms      integer,
  wait_ms     integer,
  download_ms integer,
  render_ms   integer
);
CREATE INDEX page_checks_time_idx ON page_checks (page_id, checked_at DESC);

-- ---- collections: pages listed in a sitemap or feed, filtered by path -----------------------

CREATE TABLE collections (
  id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id                uuid        NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name                   text        NOT NULL,
  -- sitemap.xml, a sitemap index, or an RSS / Atom feed
  source_url             text        NOT NULL,
  -- Only addresses under one of these paths, e.g. {"/blog/", "/industry/"}; empty means all
  path_prefixes          text[]      NOT NULL DEFAULT '{}',
  -- Text every page in the collection must contain, e.g. the article footer
  keyword                text                 CHECK (char_length(keyword) <= 300),
  check_interval_seconds integer     NOT NULL DEFAULT 3600 CHECK (check_interval_seconds BETWEEN 60 AND 2592000),
  -- Pages checked per run besides new, newest and failing ones; the rest wait their turn
  batch_size             integer     NOT NULL DEFAULT 10 CHECK (batch_size BETWEEN 1 AND 50),
  enabled                boolean     NOT NULL DEFAULT true,

  status                 text        NOT NULL DEFAULT 'unknown' CHECK (status IN ('unknown', 'up', 'down')),
  -- Failed reads of the source in a row (pages keep their own count)
  consecutive_failures   integer     NOT NULL DEFAULT 0,
  failing_since          timestamptz,
  last_checked_at        timestamptz,
  last_error             text,
  item_count             integer     NOT NULL DEFAULT 0,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX collections_site_idx ON collections (site_id, created_at);

CREATE TABLE collection_items (
  collection_id        uuid        NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  url                  text        NOT NULL,
  -- Date from the sitemap (lastmod) or feed (published / updated), when it gives one
  published_at         timestamptz,
  -- Order in the source; feeds list the newest first
  position             integer     NOT NULL DEFAULT 0,
  first_seen_at        timestamptz NOT NULL DEFAULT now(),
  last_checked_at      timestamptz,
  ok                   boolean,
  status_code          integer,
  response_ms          integer,
  error                text,
  consecutive_failures integer     NOT NULL DEFAULT 0,
  failing_since        timestamptz,
  PRIMARY KEY (collection_id, url)
);
CREATE INDEX collection_items_turn_idx ON collection_items (collection_id, last_checked_at NULLS FIRST);
