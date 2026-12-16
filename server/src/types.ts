export type SiteStatus = 'unknown' | 'up' | 'down';
export type PerfState = 'ok' | 'slow';

export interface Site {
  id: string;
  name: string;
  url: string;
  public_key: string;
  enabled: boolean;
  check_interval_seconds: number;
  timeout_ms: number;
  expected_status: number | null;
  keyword: string | null;
  lcp_threshold_ms: number;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  /** Whether the site's own address is checked; off for API-only sites */
  check_page: boolean;
  /** State of the page check alone; `status` combines it with the endpoints */
  page_status: SiteStatus;
  status: SiteStatus;
  perf_state: PerfState;
  consecutive_failures: number;
  last_checked_at: Date | null;
  created_at: Date;
}

/** What a browser check saw on the page. Lists are capped so one bad page can't bloat the table. */
export interface CheckDetails {
  page_errors: string[];
  console_errors: string[];
  failed_requests: FailedRequest[];
}

export interface FailedRequest {
  method: string;
  url: string;
  /** HTTP status for answers of 400 and above; null when the request never got an answer */
  status: number | null;
  /** Network error such as net::ERR_NAME_NOT_RESOLVED, when there was no answer */
  error: string | null;
  /** Whether the request went to the site's own domain (or a subdomain of it) */
  same_site: boolean;
}

/**
 * Where a page check's time went, in milliseconds. Null for phases that didn't happen (no redirect,
 * plain HTTP without TLS) or that the request never reached because it failed first.
 */
export interface PhaseTimings {
  /** All redirect hops before the final address, end to end */
  redirect_ms: number | null;
  dns_ms: number | null;
  connect_ms: number | null;
  tls_ms: number | null;
  /** From sending the request to the first byte of the answer (time to first byte, less connection setup) */
  wait_ms: number | null;
  download_ms: number | null;
  /** Browser checks only: from the end of the HTML download until the page was ready */
  render_ms: number | null;
}

export interface CheckResult {
  ok: boolean;
  statusCode: number | null;
  responseMs: number | null;
  error: string | null;
  details?: CheckDetails | null;
  timings?: PhaseTimings | null;
}

export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Endpoint {
  id: string;
  site_id: string;
  name: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  expected_status: number | null;
  assertions: string[];
  max_response_ms: number | null;
  enabled: boolean;
  status: SiteStatus;
  consecutive_failures: number;
  last_checked_at: Date | null;
  last_status_code: number | null;
  last_response_ms: number | null;
  last_error: string | null;
  created_at: Date;
}

/** An extra address of a site, checked the same way as the site's own page. */
export interface Page {
  id: string;
  site_id: string;
  name: string;
  url: string;
  expected_status: number | null;
  keyword: string | null;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  enabled: boolean;
  status: SiteStatus;
  consecutive_failures: number;
  last_checked_at: Date | null;
  last_status_code: number | null;
  last_response_ms: number | null;
  last_error: string | null;
  created_at: Date;
}

/** Pages listed in a sitemap or feed (blog posts, articles…), filtered by path. */
export interface Collection {
  id: string;
  site_id: string;
  name: string;
  source_url: string;
  path_prefixes: string[];
  keyword: string | null;
  check_interval_seconds: number;
  batch_size: number;
  enabled: boolean;
  status: SiteStatus;
  consecutive_failures: number;
  failing_since: Date | null;
  last_checked_at: Date | null;
  last_error: string | null;
  item_count: number;
  created_at: Date;
}

export interface CollectionItem {
  collection_id: string;
  url: string;
  published_at: Date | null;
  position: number;
  first_seen_at: Date;
  last_checked_at: Date | null;
  ok: boolean | null;
  status_code: number | null;
  response_ms: number | null;
  error: string | null;
  consecutive_failures: number;
  failing_since: Date | null;
}
