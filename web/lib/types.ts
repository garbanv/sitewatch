import type { PhaseTimings } from './phases';

export type RangeKey = '1h' | '24h' | '7d' | '30d';
export type SiteStatus = 'unknown' | 'up' | 'down';
export type PerfState = 'ok' | 'slow';

export interface PulseBucket {
  t: string;
  total: number;
  ok: number;
}

export interface SiteSummary {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  status: SiteStatus;
  perf_state: PerfState;
  check_interval_seconds: number;
  last_checked_at: string | null;
  lcp_threshold_ms: number;
  uptime_pct: number | null;
  avg_response_ms: number | null;
  lcp_p75_ms: number | null;
  errors_24h: number;
  pulse: PulseBucket[] | null;
}

export interface SiteDetail {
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
  check_page: boolean;
  page_status: SiteStatus;
  status: SiteStatus;
  perf_state: PerfState;
  consecutive_failures: number;
  last_checked_at: string | null;
  created_at: string;
  snippet: string;
}

export interface SiteInput {
  name: string;
  url: string;
  enabled?: boolean;
  check_interval_seconds?: number;
  timeout_ms?: number;
  expected_status?: number | null;
  keyword?: string | null;
  lcp_threshold_ms?: number;
  browser_check?: boolean;
  wait_for_selector?: string | null;
  fail_on_page_errors?: boolean;
  check_page?: boolean;
}

export type HttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export const HTTP_METHODS: HttpMethod[] = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** Header values come back masked; sending the mask unchanged keeps the stored value. */
export const HEADER_MASK = '••••••';

export interface Endpoint {
  id: string;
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
  last_checked_at: string | null;
  last_status_code: number | null;
  last_response_ms: number | null;
  last_error: string | null;
  checks: number;
  uptime_pct: number | null;
  avg_ms: number | null;
}

export interface EndpointInput {
  name: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  expected_status: number | null;
  assertions: string[];
  max_response_ms: number | null;
  enabled: boolean;
}

export interface FailedRequest {
  method: string;
  url: string;
  status: number | null;
  error: string | null;
  same_site: boolean;
}

/** What a browser check saw on the page. */
export interface CheckDetails {
  page_errors: string[];
  console_errors: string[];
  failed_requests: FailedRequest[];
}

export interface ChecksResponse {
  range: RangeKey;
  bucket_ms: number;
  summary: {
    total: number;
    uptime_pct: number | null;
    avg_ms: number | null;
    p95_ms: number | null;
  };
  series: { t: string; total: number; ok_count: number; avg_ms: number | null; max_ms: number | null }[];
  /** Average per phase over passing checks in the period */
  phases: PhaseTimings & { samples: number };
  latest_timed: (PhaseTimings & { checked_at: string; ok: boolean; response_ms: number | null }) | null;
  recent_failures: (PhaseTimings & {
    checked_at: string;
    status_code: number | null;
    response_ms: number | null;
    error: string | null;
    details: CheckDetails | null;
  })[];
  latest_browser_check: {
    checked_at: string;
    ok: boolean;
    status_code: number | null;
    response_ms: number | null;
    error: string | null;
    details: CheckDetails;
  } | null;
}

export interface RumResponse {
  range: RangeKey;
  bucket_ms: number;
  summary: {
    samples: number;
    ttfb_p75: number | null;
    fcp_p75: number | null;
    lcp_p75: number | null;
    inp_p75: number | null;
    cls_p75: number | null;
    load_p75: number | null;
  };
  series: { t: string; samples: number; lcp_p75: number | null }[];
  pages: {
    path: string;
    samples: number;
    ttfb_p75: number | null;
    lcp_p75: number | null;
    inp_p75: number | null;
    cls_p75: number | null;
  }[];
  devices: { device: string; samples: number; lcp_p75: number | null }[];
}

export interface ErrorGroup {
  fingerprint: string;
  count: number;
  first_seen: string;
  last_seen: string;
  message: string;
  stack: string | null;
  page_url: string | null;
}

export interface ErrorsResponse {
  range: RangeKey;
  bucket_ms: number;
  total: number;
  groups: ErrorGroup[];
  series: { t: string; count: number }[];
}

export interface Incident {
  id: number;
  started_at: string;
  resolved_at: string | null;
  reason: string | null;
}

export interface NotificationChannel {
  id: string;
  name: string;
  kind: 'discord';
  /** Masked webhook address, e.g. "discord.com/api/webhooks/123/••••Ab3x" */
  webhook_hint: string;
  events: string[];
  /** false: only the sites in site_ids */
  all_sites: boolean;
  site_ids: string[];
  enabled: boolean;
  last_sent_at: string | null;
  last_error: string | null;
  created_at: string;
}

/** A notification channel as seen from one site. */
export interface SiteChannel {
  id: string;
  name: string;
  enabled: boolean;
  all_sites: boolean;
  /** Whether this site's alerts reach the channel (always true for all-sites channels) */
  covers_site: boolean;
  last_error: string | null;
  last_sent_at: string | null;
}

export interface NotificationChannelInput {
  name?: string;
  webhook_url?: string;
  enabled?: boolean;
  all_sites?: boolean;
  site_ids?: string[];
}

/** An extra address of a site, checked like the site's own page. */
export interface Page extends PhaseTimings {
  id: string;
  name: string;
  url: string;
  expected_status: number | null;
  keyword: string | null;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  enabled: boolean;
  status: SiteStatus;
  last_checked_at: string | null;
  last_status_code: number | null;
  last_response_ms: number | null;
  last_error: string | null;
  checks: number;
  uptime_pct: number | null;
  avg_ms: number | null;
  p95_ms: number | null;
}

export interface PageInput {
  name: string;
  url: string;
  expected_status: number | null;
  keyword: string | null;
  browser_check: boolean;
  wait_for_selector: string | null;
  fail_on_page_errors: boolean;
  enabled: boolean;
}

/** Pages listed in a sitemap or feed (blog posts, articles…), filtered by path. */
export interface Collection {
  id: string;
  name: string;
  source_url: string;
  path_prefixes: string[];
  keyword: string | null;
  check_interval_seconds: number;
  batch_size: number;
  enabled: boolean;
  status: SiteStatus;
  last_checked_at: string | null;
  last_error: string | null;
  item_count: number;
  checked_count: number;
  failing_count: number;
  failing: {
    url: string;
    status_code: number | null;
    error: string | null;
    consecutive_failures: number;
    failing_since: string | null;
    last_checked_at: string | null;
  }[];
  newest: {
    url: string;
    published_at: string | null;
    ok: boolean | null;
    status_code: number | null;
    response_ms: number | null;
    error: string | null;
    last_checked_at: string | null;
  }[];
}

export interface CollectionInput {
  name: string;
  source_url: string;
  path_prefixes: string[];
  keyword: string | null;
  check_interval_seconds: number;
  batch_size: number;
  enabled: boolean;
}
