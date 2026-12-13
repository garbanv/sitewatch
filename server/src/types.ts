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

export interface CheckResult {
  ok: boolean;
  statusCode: number | null;
  responseMs: number | null;
  error: string | null;
  details?: CheckDetails | null;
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
