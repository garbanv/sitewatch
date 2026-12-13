# SiteWatch user guide

How to use the SiteWatch dashboard day to day: signing in, adding sites, reading the charts, and setting up alerts. For installing and deploying SiteWatch, see [README.md](README.md).

---

## 1. Getting in

### First time (no accounts yet)

Open the dashboard. While no accounts exist, it shows **Welcome to SiteWatch** (`/setup`) and asks you to create the first admin account (name, email, password of at least 10 characters). This page only works once.

### Everyone else

There is no public sign-up. An admin creates your account on the **Users** page and shares the password with you directly (no email is sent). Sign in at `/sign-in` with that email and password.

### Roles

| Role | What you can do |
| --- | --- |
| **Admin** | Everything, including managing users |
| **Dev** | View everything; add, edit and delete sites and endpoints |
| **Viewer** | View everything; change nothing |

---

## 2. The overview page

The home page shows **everything being watched over the last 24 hours**:

- **Overall status** banner – whether everything is healthy, plus how many JavaScript errors were reported in the last 24 hours.
- **Uptime** – average across active sites.
- **Response** – average response time.
- **Sites** table – each site's status, uptime, response time and recent errors. Click a site to open its detail page.

Pages refresh themselves every 30 seconds, so the dashboard can be left open on a screen.

---

## 3. Adding a site

1. Choose **Add a site** (Admin or Dev).
2. Fill in:
   - **Name** – e.g. `Marketing site`.
   - **Address** – the full URL, e.g. `https://example.com`.
   - **Check every** – how often to check. Accepts plain text: `30s`, `5m`, `15 minutes`, `hourly`, `6hrs`, `daily`, `weekly`, `monthly`, `3d`, `2w`. A bare number means seconds. Range: 15 seconds to 30 days.
   - **Page must contain** *(optional)* – text the page has to include for the check to pass.
   - **Expected status code** *(optional)* – defaults to any 2xx.
3. Save. The first check runs within a few seconds.

> Tip: to try SiteWatch without real traffic, add `http://localhost:3000` as a site.

### When does a check pass?

The final response (after redirects) must be a 2xx (or the expected status you set) and contain the required text, if any. A site is marked **down** after 2 failed checks in a row (configurable by whoever runs the server).

---

## 4. Browser checks (does the page actually load its data?)

A plain check only sees the HTML. If a page returns 200 but fails to load its data with JavaScript, turn on **Check in a real browser** in the site's settings. The page is then loaded in headless Chromium, like a real visitor.

Options:

- **Wait for element** – a CSS selector that only appears once data has loaded, e.g. `#products li`.
- **Page must contain** – text that must appear in the rendered page.
- **Count JavaScript errors and failed requests to this site as down** – fail the check if the page throws an uncaught error, or a request to the site's own domain (or a subdomain like `api.`) fails or returns 400+.

Good to know:

- Browser checks run at most once a minute.
- The whole check must finish within the site's timeout; allow 20–30 seconds.
- Even when a check passes, the site page shows the JavaScript errors, console errors and failed requests the last browser check saw.

---

## 5. API endpoints

Open a site, then **API endpoints → Add an endpoint**. Each endpoint has:

| Field | Notes |
| --- | --- |
| **Name** | e.g. `Product list` |
| **Method** | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD` |
| **Address** | e.g. `https://api.example.com/products` |
| **Headers** | One `Name: value` per line, e.g. `Authorization: Bearer …`. Saved values are hidden afterwards as `••••••`; leave that in place to keep the stored value. |
| **Request body** | For POST, PUT and PATCH. Sent as JSON unless you set a `Content-Type` header. |
| **Expected status code** | Default: any 2xx |
| **Fail if slower than (milliseconds)** | Optional response-time limit |
| **JSON checks** | One per line; all must pass (see below) |

### JSON checks

| Check | Passes when |
| --- | --- |
| `status == "ok"` | value equals (text in double quotes; numbers, `true`, `false`, `null` bare) |
| `type != "error"` | value differs |
| `items.length > 0` | numeric comparison (`>`, `>=`, `<`, `<=`); `.length` works on lists and text |
| `items[0].id exists` | value is present |
| `error not exists` | value is absent |
| `message contains "ready"` | text includes it, or list contains that item |

Paths start at the top of the response; use `$` for the response itself (e.g. `$.length > 0` for a list).

Endpoints run on the site's schedule. The site counts as down if its page **or any enabled endpoint** is down, and the alert names what failed, e.g. `Products: items.length > 0 failed (got 0)`.

For an API-only site, turn off **Check the address above** in the site's settings so only the endpoints are checked. A site can have up to 50 endpoints.

---

## 6. Real-visitor speed and JavaScript errors (the snippet)

Uptime checks tell you if a site is up. To see how fast it is **for real visitors** and which **JavaScript errors** they hit, add the snippet to the site.

1. Open the site in the dashboard and copy its tag (there is a copy button). It looks like:

   ```html
   <script defer src="https://monitor.example.com/snippet.js" data-key="SITE_KEY"></script>
   ```

2. Paste it into the `<head>` of every page of the site.

Optional attributes:

- `data-sample-rate="0.25"` – report timings for a quarter of page views (errors are always reported).
- `data-endpoint` – send events somewhere other than the default.

### Next.js sites

```tsx
// app/layout.tsx
import Script from 'next/script';
<Script src="https://monitor.example.com/snippet.js" data-key="SITE_KEY" strategy="afterInteractive" />
```

React error boundaries swallow errors, so forward them in `app/error.tsx` and `app/global-error.tsx`:

```tsx
'use client';
import { useEffect } from 'react';
export default function Error({ error }: { error: Error }) {
  useEffect(() => { window.sitewatch?.captureError(error); }, [error]);
  return <p>Something went wrong.</p>;
}
```

For TypeScript, declare once: `declare global { interface Window { sitewatch?: { captureError(e: unknown): void } } }`.

### What you'll see

- **Core Web Vitals** (LCP, INP, CLS and more) per page, with 75th-percentile values.
- **Errors** grouped by cause (message with digits ignored, plus the top stack frame), with counts and last seen time.

Limits worth knowing: only the first page load is measured (not client-side route changes in single-page apps); query strings are stripped and numeric/UUID path segments are collapsed (`/blog/123` → `/blog/:id`); source maps are not applied.

---

## 7. Reading a site page

Each site page shows:

- **Status** – up or down now, and current outages with their start time and reason.
- **Time range tabs** – switch between **1 hour**, **24 hours**, **7 days** and **30 days**.
- **Uptime** and **response time** charts – hover for exact values.
- **Endpoints** – status of each API endpoint.
- **Content / page speed** – visitor timings from the snippet.
- **Errors** – grouped JavaScript errors from visitors and from the last browser check.
- **Snippet tag** – ready to copy.

---

## 8. Notifications and alerts

### Discord notifications (Admins)

Open **Notifications** in the top bar to get a Discord message whenever a site goes down and when it is back up.

1. In Discord, open the channel's settings → **Integrations** → **Webhooks** → **New Webhook**, then **Copy Webhook URL**.
2. On the Notifications page, give it a **Name** (e.g. `#alerts`), paste the **Webhook URL**, and choose **Add and send a test**. A test message should appear in the channel.

The "down" message names the site, its address, when the outage started and the error, e.g. `Products: items.length > 0 failed (got 0)`. The "back up" message says how long it was down. Each channel shows **Working**, **Failing** (with Discord's reason) or **Paused**. Use **Send test**, **Pause**/**Resume**, **Replace webhook** or **Delete** as needed. The webhook address is never shown in full again after you save it.

### Server webhook

If the server also has a webhook configured (`ALERT_WEBHOOK_URL`, Slack, Discord or Mattermost style), SiteWatch posts every alert there as plain text:

| Alert | When |
| --- | --- |
| **Down** | After the failure threshold (default 2 failed checks in a row). One alert, then quiet until recovery. |
| **Back up** | On the first successful check, with how long it was down. |
| **Slow** | Every 5 minutes, the 75th-percentile LCP of the last 15 minutes is compared with the site's threshold (default 4 s, adjustable per site). Needs at least 20 page views in the window; recovers when back under 90% of the threshold. |
| **New error** *(optional)* | The first time a new kind of JavaScript error appears. |

Ask whoever runs SiteWatch to set `ALERT_WEBHOOK_URL` (and `ALERT_ON_NEW_ERRORS=true` for new-error alerts).

---

## 9. Managing users (Admins)

On the **Users** page you can:

- **Add a user** – name, email, role and a password of at least 10 characters. Share the password yourself; no email is sent.
- **Change a role** – Admin, Dev or Viewer (not for your own account, marked *(you)*).
- **Reset a password** – set a new password and share it.
- **Delete** an account.

---

## 10. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Every site shows down at once | A network problem on the machine running the checker, not the sites. |
| Browser check times out | Raise the site's timeout to 20–30 s, or check that the **Wait for element** selector actually appears. |
| No page speed data | Snippet missing or wrong `data-key`; the page's origin must match the site's address; or fewer visitors than the sample rate needs. |
| Errors split into many groups after each deploy | Your bundler renames files per release, so stack frames change. Expected; source maps aren't applied. |
| "No data in this period yet." | The site was just added, or the selected time range is before it existed. |
| Can't sign in | Ask an admin to reset your password. |

Raw checks, page views and errors are kept for 30 days by default, so the **30 days** range is the longest history available.
