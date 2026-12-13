/*
 * SiteWatch browser snippet: page-load metrics (RUM) and JavaScript error tracking.
 *
 *   <script defer src="https://YOUR-API/snippet.js" data-key="SITE_KEY"></script>
 *
 * Optional attributes:
 *   data-sample-rate="0.25"   report timings for 25% of page views (errors are always reported)
 *   data-endpoint="https://…" override where events are sent (defaults to this script's origin)
 *
 * Manual capture, e.g. from a React error boundary:
 *   window.sitewatch && window.sitewatch.captureError(error)
 *
 * Notes:
 *  - Only the initial page load is measured, not client-side route changes.
 *  - Timings are sent once, when the page is first hidden or unloaded, so interactions that
 *    happen after the visitor switches tabs are not included.
 *  - INP is approximated as the slowest interaction seen on the page.
 */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) return;

  var key = script.getAttribute('data-key');
  if (!key) return;

  var endpoint;
  try {
    endpoint = (script.getAttribute('data-endpoint') || new URL(script.src).origin).replace(/\/+$/, '');
  } catch (e) {
    return;
  }

  var sampleRate = parseFloat(script.getAttribute('data-sample-rate') || '1');
  var sampled = isNaN(sampleRate) ? true : Math.random() < sampleRate;

  // Page URL without query string or hash, so tokens and emails never leave the browser
  function pageUrl() {
    return location.origin + location.pathname;
  }

  function send(path, payload) {
    var body = JSON.stringify(payload);
    var url = endpoint + path;
    try {
      // text/plain keeps this a "simple" request: no CORS preflight
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try {
      fetch(url, {
        method: 'POST',
        body: body,
        headers: { 'content-type': 'text/plain' },
        keepalive: true,
        mode: 'cors',
        credentials: 'omit',
      }).catch(function () {});
    } catch (e) {}
  }

  // ---------------------------------------------------------------------------------------
  // Errors
  // ---------------------------------------------------------------------------------------

  var MAX_ERRORS_PER_PAGE = 10;
  var errorsSent = 0;
  var seen = {};

  function reportError(message, stack) {
    message = String(message || '').slice(0, 500);
    if (!message || message === 'Script error.') return; // cross-origin error with no details
    if (errorsSent >= MAX_ERRORS_PER_PAGE) return;

    var signature = message + '|' + String(stack || '').slice(0, 200);
    if (seen[signature]) return;
    seen[signature] = true;
    errorsSent += 1;

    send('/ingest/error', {
      k: key,
      url: pageUrl(),
      message: message,
      stack: stack ? String(stack).slice(0, 8000) : null,
    });
  }

  function describe(value) {
    try {
      return typeof value === 'string' ? value : JSON.stringify(value);
    } catch (e) {
      return String(value);
    }
  }

  window.addEventListener('error', function (event) {
    var err = event.error;
    var stack = err && err.stack ? err.stack : event.filename ? 'at ' + event.filename + ':' + event.lineno + ':' + event.colno : null;
    reportError(event.message || (err && err.message), stack);
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    if (reason && typeof reason === 'object' && reason.message) {
      reportError(reason.message, reason.stack);
    } else {
      reportError('Unhandled promise rejection: ' + describe(reason), null);
    }
  });

  window.sitewatch = {
    captureError: function (error) {
      if (error && typeof error === 'object') reportError(error.message || describe(error), error.stack);
      else reportError(describe(error), null);
    },
  };

  // ---------------------------------------------------------------------------------------
  // Page-load timings
  // ---------------------------------------------------------------------------------------

  var startedHidden = document.visibilityState === 'hidden';
  var metrics = { fcp: null, lcp: null, cls: null, inp: null };

  function observe(type, callback, options) {
    try {
      var supported = window.PerformanceObserver && PerformanceObserver.supportedEntryTypes;
      if (!supported || supported.indexOf(type) === -1) return false;
      var observer = new PerformanceObserver(function (list) {
        callback(list.getEntries());
      });
      observer.observe(Object.assign({ type: type, buffered: true }, options || {}));
      return true;
    } catch (e) {
      return false;
    }
  }

  observe('paint', function (entries) {
    entries.forEach(function (entry) {
      if (entry.name === 'first-contentful-paint') metrics.fcp = entry.startTime;
    });
  });

  observe('largest-contentful-paint', function (entries) {
    var last = entries[entries.length - 1];
    if (last) metrics.lcp = last.startTime;
  });

  // Cumulative layout shift, using the largest "session window" of shifts
  var windowValue = 0;
  var windowEntries = [];
  if (
    observe('layout-shift', function (entries) {
      entries.forEach(function (entry) {
        if (entry.hadRecentInput) return;
        var first = windowEntries[0];
        var last = windowEntries[windowEntries.length - 1];
        if (last && entry.startTime - last.startTime < 1000 && entry.startTime - first.startTime < 5000) {
          windowValue += entry.value;
          windowEntries.push(entry);
        } else {
          windowValue = entry.value;
          windowEntries = [entry];
        }
        if (windowValue > metrics.cls) metrics.cls = windowValue;
      });
    })
  ) {
    metrics.cls = 0;
  }

  // Interaction to Next Paint, approximated by the slowest interaction
  observe(
    'event',
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.interactionId && (metrics.inp === null || entry.duration > metrics.inp)) {
          metrics.inp = entry.duration;
        }
      });
    },
    { durationThreshold: 40 },
  );

  var reported = false;

  function reportTimings() {
    if (reported || !sampled || startedHidden) return;

    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    var payload = {
      k: key,
      url: pageUrl(),
      ttfb: nav ? nav.responseStart : null,
      fcp: metrics.fcp,
      lcp: metrics.lcp,
      cls: metrics.cls,
      inp: metrics.inp,
      load: nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : null,
      mobile: !!(window.matchMedia && window.matchMedia('(max-width: 767px)').matches),
    };

    if (payload.ttfb === null && payload.fcp === null && payload.lcp === null && payload.load === null) return;
    reported = true;
    send('/ingest/rum', payload);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') reportTimings();
  });
  window.addEventListener('pagehide', reportTimings);
})();
