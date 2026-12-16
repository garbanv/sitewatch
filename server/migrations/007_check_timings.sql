-- Where the time of each page check went. Plain HTTP checks fill redirect to download; browser
-- checks also fill render_ms (from the end of the HTML download until the page was ready).
-- Columns rather than jsonb so the dashboard can average them per phase.

ALTER TABLE checks
  ADD COLUMN redirect_ms integer,
  ADD COLUMN dns_ms      integer,
  ADD COLUMN connect_ms  integer,
  ADD COLUMN tls_ms      integer,
  ADD COLUMN wait_ms     integer,
  ADD COLUMN download_ms integer,
  ADD COLUMN render_ms   integer;
