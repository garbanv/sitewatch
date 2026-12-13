-- Browser checks: load the page in headless Chromium instead of a plain HTTP request,
-- so pages that answer 200 but fail to load their data are caught.
ALTER TABLE sites
  ADD COLUMN browser_check     boolean NOT NULL DEFAULT false,
  -- CSS selector that must appear once the page has loaded its data, e.g. "#products li"
  ADD COLUMN wait_for_selector text CHECK (char_length(wait_for_selector) <= 300),
  -- Fail the check on uncaught JavaScript errors or failed requests to the site's own domain
  ADD COLUMN fail_on_page_errors boolean NOT NULL DEFAULT false;

-- What a browser check saw: page errors, console errors and failed requests.
-- NULL for plain HTTP checks.
ALTER TABLE checks ADD COLUMN details jsonb;
