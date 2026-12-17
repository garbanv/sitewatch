# SiteWatch

A small, self-hosted monitor for our own websites. It answers three questions:

1. **Is the site up, and does it load its data?** An uptime checker requests each site every 15 seconds up to once a month, and can also check that the page contains a given text. With a **browser check**, the page is loaded in headless Chromium instead, so a page that answers 200 but fails to load its data is caught.
   Each site can also have **more pages** (such as `/blog` or `/pricing`), **collections** of pages read from a sitemap or feed (such as every blog post), and **API endpoints** (method, headers, body, JSON checks, response-time limit), all checked on the same schedule.
2. **Is it slow for real visitors?** A snippet in the page reports load timings (Core Web Vitals) from visitors' browsers.
3. **Is it throwing JavaScript errors?** The same snippet reports uncaught errors and unhandled promise rejections, grouped by cause.

When a site goes down, recovers, or gets slow, SiteWatch posts to a webhook (Slack-style) and logs it.

```
Visitor's browser ── snippet.js ──▶  Express API  ──▶  PostgreSQL
                                      ▲   │  uptime checker + alerts run inside this process
Next.js dashboard ── Bearer token ────┘   (sign-in: Better Auth, users stored in the same PostgreSQL)   └──▶  webhook
```

- `server/` Express + TypeScript + plain SQL with `pg` (no ORM). Also serves `snippet.js`.
- `web/` Next.js (App Router) dashboard with sign-in through [Better Auth](https://better-auth.com) (email and password) and three roles. Modern card layout with automatic dark mode, Geist font and lucide icons. No charting library: charts are server-rendered SVG with a small client component for hover tooltips. Pages refresh themselves every 30 seconds.

## Run it locally

You need Node.js 22 (Next.js 16 needs 20.9 or newer) and PostgreSQL 14 or newer. The queries use `date_bin`, which arrived in 14.

```bash
docker compose up -d                      # PostgreSQL on :5432 (skip if you have your own)

cd server
cp .env.example .env                      # set ADMIN_TOKEN to a long random value
npm install
npx playwright install chromium           # only needed for browser checks
npm run dev                               # API + checker on :4000, migrations run on start

cd ../web
cp .env.example .env.local                # same ADMIN_TOKEN and DATABASE_URL, plus BETTER_AUTH_SECRET
npm install
npm run dev                               # dashboard on http://localhost:3000
```

Open the dashboard. The first time, it asks you to create the first admin account. Then choose **Add a site**, and the first check runs within a few seconds.

## Users and roles

| Role | Can |
| --- | --- |
| Admin | Everything: add, edit and delete sites, and manage users on the **Users** page |
| Dev | View everything, and add, edit and delete sites |
| Viewer | View everything, change nothing |

There is no public sign-up. The setup page (`/setup`) works only while there are no accounts and creates the first admin; after that, admins add people on the Users page, set their role and password, reset passwords and delete accounts. No email is sent, so share the password yourself. Passwords need at least 10 characters.

## Check intervals

"Check every" accepts text: `30s`, `5m`, `15 minutes`, `hourly`, `6hrs`, `12hrs`, `24hrs`, `48hrs`, `72hrs`, `daily`, `weekly`, `monthly`, `3d`, `2w`. A bare number is seconds. The range is 15 seconds to monthly (30 days). For a quick try without any real traffic, add `http://localhost:3000` as a site.

To check a site without waiting for its schedule, press **Check now** at the top of its page (admins and devs). It runs everything the schedule would (the main page, endpoints, extra pages and collections, whose sources are reread) and shows the page again once the results are in. It is a real check: failures count towards the site going down and can send alerts. The same thing is `POST /api/sites/:id/check` on the admin API.

## Add the snippet to a site

Each site page in the dashboard shows its own tag. It looks like this:

```html
<script defer src="https://monitor.example.com/snippet.js" data-key="SITE_KEY"></script>
```

Optional attributes: `data-sample-rate="0.25"` reports timings for a quarter of page views (errors are always reported), and `data-endpoint` overrides where events are sent.

In a Next.js site:

```tsx
// app/layout.tsx
import Script from 'next/script';
<Script src="https://monitor.example.com/snippet.js" data-key="SITE_KEY" strategy="afterInteractive" />

// app/error.tsx and app/global-error.tsx: React error boundaries swallow errors, so forward them
'use client';
import { useEffect } from 'react';
export default function Error({ error }: { error: Error }) {
  useEffect(() => { window.sitewatch?.captureError(error); }, [error]);
  return <p>Something went wrong.</p>;
}
```

(Add `declare global { interface Window { sitewatch?: { captureError(e: unknown): void } } }` once for TypeScript.)

## Configuration

**server/.env**

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL connection string |
| `ADMIN_TOKEN` | required | Bearer token for the admin API; the dashboard sends it |
| `PUBLIC_URL` | `http://localhost:4000` | Address browsers use to reach this API; baked into the snippet tag |
| `PORT` | `4000` | Listen port |
| `DASHBOARD_URL` | empty | Address of the dashboard; Discord notifications link to the site's page there |
| `ALERT_WEBHOOK_URL` | empty | Receives `{"text": "...", "content": "..."}` on alerts (Slack, Discord, Mattermost style) |
| `FAILURE_THRESHOLD` | `2` | Consecutive failed checks before a site counts as down |
| `RETENTION_DAYS` | `30` | Raw checks, page views and errors older than this are deleted |
| `ALERT_ON_NEW_ERRORS` | `false` | Alert the first time a new kind of JavaScript error appears |
| `MAX_BROWSER_CHECKS` | `2` | Browser checks that may run at the same time; each one is a Chromium tab |

**web/.env.local**

| Variable | Purpose |
| --- | --- |
| `API_URL` | Where the Next.js server reaches the Express API |
| `ADMIN_TOKEN` | Same value as the server's. Used only on the Next.js server, never sent to the browser |
| `DATABASE_URL` | Same database as the server; Better Auth keeps users and sessions there |
| `BETTER_AUTH_SECRET` | Long random value that signs session cookies |
| `BETTER_AUTH_URL` | Address people open the dashboard at, e.g. `https://monitor.example.com` |
| `DASHBOARD_TIMEZONE` | IANA time zone for displayed dates, default `UTC` |

## Notifications

Admins add Discord channels on the **Notifications** page: in Discord, open the channel's settings, then **Integrations → Webhooks → New Webhook → Copy Webhook URL**, and paste it there. A test message is sent straight away, and **Send test** sends another at any time.

Each channel gets a message when a site goes down, naming the site, its address, when it started and every part that failed: the site's main page, an extra page, an API endpoint or a collection, each with what was checked and its error (for example `API · Products`, `GET shop.example/api/products`, `items.length > 0 failed (got 0)`). If more parts fail while the site is still down, the channel gets one more message naming just those, so a second problem isn't hidden by the first. When everything passes again it gets a back-up message with how long the site was down.

A channel covers **all sites** (including ones added later) or **only the sites that turn it on**, so each team or client can have its own Discord channel. Each site has a **Notifications** tab that shows only the channels told about that site. Admins add a Discord channel for the site right there (it covers only that site), reuse a channel they already have, or remove one from the site. The Notifications page is where channels are added, tested, paused and set to all sites or chosen sites, and it lists the sites each channel covers. The test message says which sites the channel covers. Channels can be paused, and the page shows whether the last message got through. Only Discord webhook addresses are accepted, and they are stored in the database and never shown in full again.

`ALERT_WEBHOOK_URL` still works as before and receives every alert as plain text, including the slow and new-error alerts.

## How alerts work

- **Down:** after `FAILURE_THRESHOLD` failed checks in a row. One alert, then silence until recovery. The outage is stored with its start time and reason.
- **Back up:** on the first successful check, with the downtime.
- **Slow:** every 5 minutes, the 75th-percentile LCP of the last 15 minutes is compared with the site's threshold (default 4 s, adjustable per site). It needs at least 20 page views in the window, and it recovers once the value is back under 90% of the threshold.
- **New error:** optional, once per error group.

Every page check also records **where the time went**: redirects, DNS lookup, connecting, TLS, waiting for the server's first byte and downloading the page, plus, for browser checks, rendering until the page was ready. Each check opens a fresh connection, so DNS, connect and TLS are paid every time, as for a first-time visitor. The site page's **Response time** tab shows the response-time chart and the average per phase for the period next to the latest check, and a failed check says which phase it stopped in (for example *Stopped while waiting for the server to answer*). API endpoint checks record only their total time.

A check passes when the final response (after redirects) is a 2xx, or matches the expected status code you set, and contains the required text if you set one.

## More pages

Open a site, go to the **Pages and APIs** tab and use **More pages → Add a page**. Each page has a name, an address (a path on the site such as `/blog`, or a full address), and the same options as the site's own page: text it must contain, an expected status code, an element to wait for, a real-browser check and counting JavaScript errors as down. Pages run on the site's schedule and timeout, at most 3 at a time; a page with a browser check makes the site run at most once a minute. Each page goes down after `FAILURE_THRESHOLD` failures in a row, the site is down while any enabled page is down, and the **Response time** tab shows each page's average, slowest 1 in 20 and timing breakdown. A site can have up to 20 pages.

## Collections

A collection checks a group of pages that changes over time, such as blog posts, news articles or products, without listing them by hand. Use **Collections → Add a collection** on the **Pages and APIs** tab and give it:

- a **sitemap or feed**: `sitemap.xml`, a sitemap index (up to 25 of its sitemaps are read), or an RSS or Atom feed; a path such as `/sitemap.xml` works too;
- optionally, **only pages under** one or more paths, one per line, such as `/blog` and `/industry`. `/blog` means the pages under `/blog/`, not `/blog` itself (add that as a page if you want it checked);
- optionally, text **every page must contain**, such as a phrase from the article template;
- how often to **read the source** (default hourly, at most as often as the site is checked) and how many **other pages per run** to check (default 10).

Each time the source is read, SiteWatch checks, in this order: pages that failed last time, the 3 newest pages (by the sitemap's `lastmod` or the feed's dates), pages that just appeared, and a batch of the pages checked longest ago, at most 50 per run, so every page gets its turn. Pages that are failing are also retried on every check of the site, so an alert doesn't wait for the next read. A collection is down when a page in it fails `FAILURE_THRESHOLD` checks in a row, when the source can't be read `FAILURE_THRESHOLD` times in a row, or when it lists no pages under the paths. The site is down while any enabled collection is, and the alert names the collection and an example page (`Articles: 1 of 34 pages failing, e.g. /blog/x: Unexpected HTTP status 404`). The card shows the failing pages and the newest pages with their last result. Pages in a collection get a plain HTTP check, not a browser check. A site can have up to 10 collections.

## API endpoints

Open a site, go to the **Pages and APIs** tab and use **API endpoints → Add an endpoint**. Each endpoint has:

- a method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`) and address;
- headers, one `Name: value` per line, for example `Authorization: Bearer …`. Saved values are never shown again: the form shows `••••••`, and leaving that in place keeps the stored value;
- a request body for `POST`, `PUT` and `PATCH`, sent as JSON unless you set a `Content-Type` header;
- an expected status code (default: any 2xx) and an optional response-time limit;
- JSON checks, one per line, all of which must pass:

| Check | Passes when |
| --- | --- |
| `status == "ok"` | the value equals; text in double quotes, numbers, `true`, `false` and `null` bare |
| `type != "error"` | the value differs |
| `items.length > 0` | numbers compare with `>`, `>=`, `<`, `<=`; `.length` works on lists and text |
| `items[0].id exists` | the value is present |
| `error not exists` | the value is absent |
| `message contains "ready"` | the text includes it, or the list has that item |

Paths start at the top of the response; use `$` for the response itself (`$.length > 0` for a list).

Endpoints run on the site's schedule and timeout, at most 5 at a time per site. Each one goes down after `FAILURE_THRESHOLD` failures in a row, and the site is down while its page or any enabled endpoint is down: one incident and one alert per outage, naming what failed (`Products: items.length > 0 failed (got 0)`). Response bodies aren't stored, only the outcome. For an API-only site, turn off **Check the address above** in the site's settings. A site can have up to 50 endpoints.

## Browser checks

Turn on **Check in a real browser** for a site to load it the way a visitor does, JavaScript included. The check fails when:

- the page doesn't finish loading, or answers with an unexpected status;
- **Wait for element** is set (a CSS selector such as `#products li`) and nothing matching becomes visible;
- **Page must contain** is set and the text doesn't show up in the rendered page;
- **Count JavaScript errors and failed requests to this site as down** is on, and the page throws an uncaught error or a request to the site's own domain (or a subdomain, such as `api.`) fails or answers 400 or above.

The selector or keyword is how you prove the data loaded, so pick something that only appears once it has. Even when a check passes, the dashboard shows the JavaScript errors, console errors and failed requests the last browser check saw.

Browser checks run at most once a minute, and the whole check, including waiting for content, must finish within the site's timeout, so allow 20 to 30 seconds. Sites added with a browser check get 30 seconds. One Chromium is shared by all checks and started on first use. Requests to this server's `/ingest` are answered locally, so checks never show up as visitors in page speed data.

## Deploy on Coolify

`docker-compose.coolify.yml` runs the whole stack: PostgreSQL, the API (with Chromium for browser checks) and the dashboard. Coolify builds the images from `server/Dockerfile` and `web/Dockerfile`.

1. Push this project to a Git repository Coolify can reach (GitHub, GitLab, Gitea…). `.env` files are ignored, so no secrets go with it.
2. In Coolify: **New resource → your repository**, build pack **Docker Compose**, Base Directory `/`, Docker Compose Location `/docker-compose.coolify.yml`.
3. Under **Domains**, give two services a domain (Coolify suggests generated ones):
   - `web`: the dashboard, e.g. `https://sitewatch.example.com:3000` (the `:3000` is the container port Coolify routes to);
   - `server`: the API, e.g. `https://sitewatch-api.example.com:4000`. It must be public: visitors' browsers load `/snippet.js` and send `/ingest/*` there.
4. Optional, under **Environment Variables**: `ALERT_WEBHOOK_URL`, `DASHBOARD_TIMEZONE` (default `UTC`), `FAILURE_THRESHOLD`, `RETENTION_DAYS`, `ALERT_ON_NEW_ERRORS`, `MAX_BROWSER_CHECKS`. The database password, admin token and Better Auth secret are generated by Coolify (`SERVICE_PASSWORD_POSTGRES`, `SERVICE_HEX_64_ADMINTOKEN`, `SERVICE_HEX_64_AUTHSECRET`) and kept between deployments.
5. Deploy. The server runs the migrations on start, and the dashboard waits for it. Open the dashboard's domain to create the first admin.

The database lives in the `sitewatch-db` volume, so redeploys keep it. The server container gets 512 MB of shared memory for Chromium. To build and run the same stack on your own machine, give it values for the `SERVICE_*` variables in an env file and publish ports with an override file, for example `docker compose --env-file my.env -f docker-compose.coolify.yml -f ports.yml up -d --build`.

## Deploying

- Run `npm run build && npm start` in both folders, behind HTTPS, so passwords and session cookies aren't sent in clear text.
- The browser only needs `/snippet.js` and `/ingest/*` from the API. In your reverse proxy, expose just those publicly and keep `/api/*` reachable only from the Next.js server. The admin API is token-protected, but there's no reason to leave it open.
- The ingest endpoints are guarded by the site's public key (visible in page source), an `Origin` check, a per-site rate limit (600 page views and 120 errors per minute) and input clamping. That keeps accidents and casual spam out; it won't stop someone determined to send fake data.
- Run one instance of the server. The scheduler claims work with `FOR UPDATE SKIP LOCKED`, so a second instance won't double-check sites, but the rate limiter and key cache are per process.

## Good to know

- Only the initial page load is measured. Client-side route changes in a single-page app are not.
- Timings are sent once, when the page is first hidden or closed, so interactions after a visitor switches tabs aren't included.
- INP is approximated by the slowest interaction on the page.
- Query strings and fragments are removed from URLs in the browser and again on the server. Numeric and UUID path segments are collapsed (`/blog/123` becomes `/blog/:id`) so the per-page table stays readable.
- Errors are grouped by message (digits ignored) plus the top stack frame without line numbers. Bundles that rename files on every deploy start new groups after each release. Source maps are not applied.
- The checker runs from the machine hosting the API. A network problem on that machine looks like every site being down; for stronger confidence, run a second checker elsewhere.

## Ideas for later

Email alerts, per-site webhooks, browser checks for collection pages, source-map support, TLS certificate expiry warnings, a public status page, multi-region checks, and soft-navigation tracking for single-page apps.
