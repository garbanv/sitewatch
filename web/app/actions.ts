'use server';

import { APIError } from 'better-auth/api';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { auth } from '@/lib/auth';
import { readInterval } from '@/lib/interval';
import { isRole } from '@/lib/roles';
import { needsSetup, requireAdmin, requireEditor } from '@/lib/session';
import { HTTP_METHODS, type CollectionInput, type EndpointInput, type HttpMethod, type PageInput, type SiteInput } from '@/lib/types';

function messageFor(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof APIError) return err.body?.message ?? err.message;
  return 'Could not reach the SiteWatch API. Check that the server is running.';
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

function optionalInt(formData: FormData, name: string): number | undefined {
  const raw = text(formData, name);
  return raw === '' ? undefined : Number(raw);
}

/** Reads "Check every"; on bad input sends the person back to `back` with a message. */
function interval(formData: FormData, back: (error: string) => string): number | undefined {
  const raw = text(formData, 'check_interval');
  if (raw === '') return undefined;
  const result = readInterval(raw);
  if ('error' in result) redirect(back(result.error));
  return result.seconds;
}

// ---- sites (admins and devs) -------------------------------------------------------------------

export async function createSite(formData: FormData): Promise<void> {
  await requireEditor();
  const input: SiteInput = {
    name: text(formData, 'name'),
    url: text(formData, 'url'),
    check_interval_seconds: interval(formData, (e) => `/?error=${encodeURIComponent(e)}`),
    keyword: text(formData, 'keyword') || null,
    browser_check: formData.get('browser_check') === 'on',
    wait_for_selector: text(formData, 'wait_for_selector') || null,
  };
  // A real browser needs longer than a plain request to load the page and its data
  if (input.browser_check) input.timeout_ms = 30_000;

  let id: string;
  try {
    id = (await api.createSite(input)).id;
  } catch (err) {
    redirect(`/?error=${encodeURIComponent(messageFor(err))}`);
  }
  redirect(`/sites/${id}`);
}

export async function updateSite(id: string, formData: FormData): Promise<void> {
  await requireEditor();
  const back = (e: string) => `/sites/${id}?error=${encodeURIComponent(e)}#settings`;
  const expectedStatus = text(formData, 'expected_status');
  const input: Partial<SiteInput> = {
    name: text(formData, 'name'),
    url: text(formData, 'url'),
    enabled: formData.get('enabled') === 'on',
    check_interval_seconds: interval(formData, back),
    timeout_ms: optionalInt(formData, 'timeout_ms'),
    expected_status: expectedStatus === '' ? null : Number(expectedStatus),
    keyword: text(formData, 'keyword') || null,
    lcp_threshold_ms: optionalInt(formData, 'lcp_threshold_ms'),
    browser_check: formData.get('browser_check') === 'on',
    wait_for_selector: text(formData, 'wait_for_selector') || null,
    fail_on_page_errors: formData.get('fail_on_page_errors') === 'on',
    check_page: formData.get('check_page') === 'on',
  };

  try {
    await api.updateSite(id, input);
  } catch (err) {
    redirect(back(messageFor(err)));
  }
  redirect(`/sites/${id}?saved=1#settings`);
}

export async function deleteSite(id: string): Promise<void> {
  await requireEditor();
  try {
    await api.deleteSite(id);
  } catch (err) {
    redirect(`/sites/${id}?error=${encodeURIComponent(messageFor(err))}#settings`);
  }
  redirect('/');
}

// ---- API endpoints (admins and devs) ---------------------------------------------------------------

/** "Name: value" per line. Returns a message on the first line that doesn't fit. */
function parseHeaderLines(raw: string): { headers: Record<string, string> } | { error: string } {
  const headers: Record<string, string> = {};
  for (const [i, line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return { error: `Header line ${i + 1} should look like "Authorization: Bearer …".` };
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return { headers };
}

function endpointInput(formData: FormData, back: (error: string) => string): EndpointInput {
  const method = text(formData, 'method').toUpperCase();
  const headers = parseHeaderLines(String(formData.get('headers') ?? ''));
  if ('error' in headers) redirect(back(headers.error));
  const expectedStatus = text(formData, 'expected_status');
  const maxMs = text(formData, 'max_response_ms');
  return {
    name: text(formData, 'name'),
    method: (HTTP_METHODS.includes(method as HttpMethod) ? method : 'GET') as HttpMethod,
    url: text(formData, 'url'),
    headers: headers.headers,
    body: String(formData.get('body') ?? '').trim() || null,
    expected_status: expectedStatus === '' ? null : Number(expectedStatus),
    assertions: String(formData.get('assertions') ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
    max_response_ms: maxMs === '' ? null : Number(maxMs),
    enabled: formData.get('enabled') === 'on',
  };
}

export async function createEndpoint(siteId: string, formData: FormData): Promise<void> {
  await requireEditor();
  const back = (e: string) => `/sites/${siteId}?tab=checks&error=${encodeURIComponent(e)}#endpoints`;
  const input = endpointInput(formData, back); // may redirect back with a message, so outside the try
  try {
    await api.createEndpoint(siteId, input);
  } catch (err) {
    redirect(back(messageFor(err)));
  }
  redirect(`/sites/${siteId}?tab=checks&endpoint=added#endpoints`);
}

export async function updateEndpoint(siteId: string, endpointId: string, formData: FormData): Promise<void> {
  await requireEditor();
  const back = (e: string) => `/sites/${siteId}?tab=checks&error=${encodeURIComponent(e)}#endpoints`;
  const input = endpointInput(formData, back); // may redirect back with a message, so outside the try
  try {
    await api.updateEndpoint(siteId, endpointId, input);
  } catch (err) {
    redirect(back(messageFor(err)));
  }
  redirect(`/sites/${siteId}?tab=checks&endpoint=saved#endpoints`);
}

export async function deleteEndpoint(siteId: string, endpointId: string): Promise<void> {
  await requireEditor();
  try {
    await api.deleteEndpoint(siteId, endpointId);
  } catch (err) {
    redirect(`/sites/${siteId}?tab=checks&error=${encodeURIComponent(messageFor(err))}#endpoints`);
  }
  redirect(`/sites/${siteId}?tab=checks&endpoint=deleted#endpoints`);
}

// ---- extra pages and collections (admins and devs) ------------------------------------------------

type Done = 'page-added' | 'page-saved' | 'page-deleted' | 'collection-added' | 'collection-saved' | 'collection-deleted';

/** Runs the API call, then goes back to the site page at the card's anchor with a notice or the error. */
async function saveContent(siteId: string, anchor: string, done: Done, call: () => Promise<unknown>): Promise<void> {
  try {
    await call();
  } catch (err) {
    redirect(`/sites/${siteId}?tab=checks&error=${encodeURIComponent(messageFor(err))}#${anchor}`);
  }
  redirect(`/sites/${siteId}?tab=checks&done=${done}#${anchor}`);
}

function optional(formData: FormData, name: string): string | null {
  return text(formData, name) || null;
}

function pageInput(formData: FormData): PageInput {
  const expectedStatus = text(formData, 'expected_status');
  return {
    name: text(formData, 'name'),
    url: text(formData, 'url'),
    expected_status: expectedStatus === '' ? null : Number(expectedStatus),
    keyword: optional(formData, 'keyword'),
    browser_check: formData.get('browser_check') === 'on',
    wait_for_selector: optional(formData, 'wait_for_selector'),
    fail_on_page_errors: formData.get('fail_on_page_errors') === 'on',
    enabled: formData.get('enabled') === 'on',
  };
}

export async function createPage(siteId: string, formData: FormData): Promise<void> {
  await requireEditor();
  await saveContent(siteId, 'pages', 'page-added', () => api.createPage(siteId, pageInput(formData)));
}

export async function updatePage(siteId: string, pageId: string, formData: FormData): Promise<void> {
  await requireEditor();
  await saveContent(siteId, 'pages', 'page-saved', () => api.updatePage(siteId, pageId, pageInput(formData)));
}

export async function deletePage(siteId: string, pageId: string): Promise<void> {
  await requireEditor();
  await saveContent(siteId, 'pages', 'page-deleted', () => api.deletePage(siteId, pageId));
}

function collectionInput(formData: FormData, back: (error: string) => string): CollectionInput {
  const interval = readInterval(text(formData, 'check_interval') || 'hourly');
  if ('error' in interval) redirect(back(interval.error));
  if (interval.seconds < 60) redirect(back('Collections can be checked at most once a minute.'));
  const batch = Number(text(formData, 'batch_size') || 10);
  return {
    name: text(formData, 'name'),
    source_url: text(formData, 'source_url'),
    path_prefixes: String(formData.get('path_prefixes') ?? '')
      .split(/[\r\n,]+/)
      .map((p) => p.trim())
      .filter(Boolean),
    keyword: optional(formData, 'keyword'),
    check_interval_seconds: interval.seconds,
    batch_size: batch,
    enabled: formData.get('enabled') === 'on',
  };
}

export async function createCollection(siteId: string, formData: FormData): Promise<void> {
  await requireEditor();
  const back = (e: string) => `/sites/${siteId}?tab=checks&error=${encodeURIComponent(e)}#collections`;
  const input = collectionInput(formData, back); // may redirect back with a message, so outside the try
  await saveContent(siteId, 'collections', 'collection-added', () => api.createCollection(siteId, input));
}

export async function updateCollection(siteId: string, collectionId: string, formData: FormData): Promise<void> {
  await requireEditor();
  const back = (e: string) => `/sites/${siteId}?tab=checks&error=${encodeURIComponent(e)}#collections`;
  const input = collectionInput(formData, back);
  await saveContent(siteId, 'collections', 'collection-saved', () => api.updateCollection(siteId, collectionId, input));
}

export async function deleteCollection(siteId: string, collectionId: string): Promise<void> {
  await requireEditor();
  await saveContent(siteId, 'collections', 'collection-deleted', () => api.deleteCollection(siteId, collectionId));
}

// ---- signing in --------------------------------------------------------------------------------

export async function signIn(formData: FormData): Promise<void> {
  try {
    await auth.api.signInEmail({
      body: { email: text(formData, 'email'), password: String(formData.get('password') ?? '') },
      headers: await headers(),
    });
  } catch (err) {
    const message = err instanceof APIError ? 'Wrong email or password.' : messageFor(err);
    redirect(`/sign-in?error=${encodeURIComponent(message)}`);
  }
  redirect('/');
}

export async function signOut(): Promise<void> {
  await auth.api.signOut({ headers: await headers() });
  redirect('/sign-in');
}

/** Creates the first admin. Only works while there are no accounts at all. */
export async function setupFirstAdmin(formData: FormData): Promise<void> {
  if (!(await needsSetup())) redirect('/sign-in');
  const email = text(formData, 'email');
  const password = String(formData.get('password') ?? '');
  try {
    // Called without a session, so Better Auth treats it as trusted server code
    await auth.api.createUser({ body: { name: text(formData, 'name'), email, password, role: 'admin' } });
    await auth.api.signInEmail({ body: { email, password }, headers: await headers() });
  } catch (err) {
    redirect(`/setup?error=${encodeURIComponent(messageFor(err))}`);
  }
  redirect('/');
}

// ---- users (admins only) -----------------------------------------------------------------------

const usersPage = (key: 'error' | 'saved', message: string) => `/users?${key}=${encodeURIComponent(message)}`;

export async function createUser(formData: FormData): Promise<void> {
  await requireAdmin();
  const role = text(formData, 'role');
  if (!isRole(role)) redirect(usersPage('error', 'Pick a role.'));
  const name = text(formData, 'name');
  try {
    await auth.api.createUser({
      body: { name, email: text(formData, 'email'), password: String(formData.get('password') ?? ''), role },
      headers: await headers(),
    });
  } catch (err) {
    redirect(usersPage('error', messageFor(err)));
  }
  redirect(usersPage('saved', `${name} can now sign in.`));
}

export async function setUserRole(userId: string, formData: FormData): Promise<void> {
  const session = await requireAdmin();
  const role = text(formData, 'role');
  if (!isRole(role)) redirect(usersPage('error', 'Pick a role.'));
  if (userId === session.user.id && role !== 'admin') {
    redirect(usersPage('error', "You can't remove your own admin role. Ask another admin."));
  }
  try {
    await auth.api.setRole({ body: { userId, role }, headers: await headers() });
  } catch (err) {
    redirect(usersPage('error', messageFor(err)));
  }
  redirect(usersPage('saved', 'Role updated.'));
}

export async function setUserPassword(userId: string, formData: FormData): Promise<void> {
  await requireAdmin();
  try {
    await auth.api.setUserPassword({
      body: { userId, newPassword: String(formData.get('password') ?? '') },
      headers: await headers(),
    });
  } catch (err) {
    redirect(usersPage('error', messageFor(err)));
  }
  redirect(usersPage('saved', 'Password changed.'));
}

export async function deleteUser(userId: string): Promise<void> {
  const session = await requireAdmin();
  if (userId === session.user.id) redirect(usersPage('error', "You can't delete your own account."));
  try {
    await auth.api.removeUser({ body: { userId }, headers: await headers() });
  } catch (err) {
    redirect(usersPage('error', messageFor(err)));
  }
  redirect(usersPage('saved', 'User deleted.'));
}

// ---- notifications (admins only) ---------------------------------------------------------------

const notificationsPage = (key: 'error' | 'saved', message: string) =>
  `/notifications?${key}=${encodeURIComponent(message)}`;

/** Reads the "Which sites" choice. The sites themselves are turned on from each site's page. */
function siteChoice(formData: FormData): { all_sites: boolean } {
  return { all_sites: text(formData, 'sites') !== 'chosen' };
}

export async function createNotification(formData: FormData): Promise<void> {
  await requireAdmin();
  const name = text(formData, 'name');
  let id: string;
  try {
    ({ id } = await api.createNotification({ name, webhook_url: text(formData, 'webhook_url'), ...siteChoice(formData) }));
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  // Send a test right away so a wrong address shows up now, not during the next outage
  try {
    await api.testNotification(id);
  } catch (err) {
    redirect(notificationsPage('error', `${name} was added, but the test message failed: ${messageFor(err)}`));
  }
  redirect(notificationsPage('saved', `${name} was added. A test message was sent to Discord.`));
}

export async function testNotification(id: string): Promise<void> {
  await requireAdmin();
  try {
    await api.testNotification(id);
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  redirect(notificationsPage('saved', 'Test message sent. Check the Discord channel.'));
}

export async function setNotificationEnabled(id: string, enabled: boolean): Promise<void> {
  await requireAdmin();
  try {
    await api.updateNotification(id, { enabled });
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  redirect(notificationsPage('saved', enabled ? 'Notifications resumed.' : 'Notifications paused.'));
}

export async function updateNotificationWebhook(id: string, formData: FormData): Promise<void> {
  await requireAdmin();
  try {
    await api.updateNotification(id, { webhook_url: text(formData, 'webhook_url') });
    await api.testNotification(id);
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  redirect(notificationsPage('saved', 'Webhook updated. A test message was sent to Discord.'));
}

export async function updateNotificationSites(id: string, formData: FormData): Promise<void> {
  await requireAdmin();
  const choice = siteChoice(formData);
  try {
    await api.updateNotification(id, choice);
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  redirect(
    notificationsPage(
      'saved',
      choice.all_sites
        ? 'This channel now gets alerts for all sites.'
        : "This channel now gets alerts only for sites that turn it on, from each site's Notifications tab.",
    ),
  );
}

/** Adds a Discord channel that only this site alerts, and sends it a test. */
export async function createSiteNotification(siteId: string, formData: FormData): Promise<void> {
  await requireAdmin();
  const back = `/sites/${siteId}?tab=alerts`;
  let id: string;
  try {
    ({ id } = await api.createNotification({
      name: text(formData, 'name'),
      webhook_url: text(formData, 'webhook_url'),
      all_sites: false,
      site_ids: [siteId],
    }));
  } catch (err) {
    redirect(`${back}&error=${encodeURIComponent(messageFor(err))}`);
  }
  try {
    await api.testNotification(id);
  } catch (err) {
    redirect(`${back}&error=${encodeURIComponent(`The channel was added, but the test message failed: ${messageFor(err)}`)}`);
  }
  redirect(`${back}&done=channel-added`);
}

/** "Use a channel you already have": the chosen channel starts alerting for this site. */
export async function addExistingSiteNotification(siteId: string, formData: FormData): Promise<void> {
  const channelId = text(formData, 'channel_id');
  if (!channelId) redirect(`/sites/${siteId}?tab=alerts&error=${encodeURIComponent('Choose a channel.')}`);
  await setSiteNotification(siteId, channelId, true);
}

/** The Check now button: runs every check of the site, then shows the page again with the results. */
export async function checkSiteNow(siteId: string, formData: FormData): Promise<void> {
  await requireEditor();
  const params = new URLSearchParams();
  const tab = text(formData, 'tab');
  const range = text(formData, 'range');
  if (tab && /^[a-z]+$/.test(tab)) params.set('tab', tab);
  if (range && /^[a-z0-9]+$/.test(range)) params.set('range', range);
  try {
    await api.checkSiteNow(siteId);
  } catch (err) {
    params.set('error', messageFor(err));
    redirect(`/sites/${siteId}?${params}`);
  }
  params.set('done', 'checked');
  redirect(`/sites/${siteId}?${params}`);
}

/** The switch on a site's Notifications tab: this site's alerts to one channel, on or off. */
export async function setSiteNotification(siteId: string, channelId: string, on: boolean): Promise<void> {
  await requireAdmin();
  const back = `/sites/${siteId}?tab=alerts`;
  try {
    await api.setSiteNotification(siteId, channelId, on);
  } catch (err) {
    redirect(`${back}&error=${encodeURIComponent(messageFor(err))}`);
  }
  redirect(`${back}&done=${on ? 'channel-on' : 'channel-off'}`);
}

export async function deleteNotification(id: string): Promise<void> {
  await requireAdmin();
  try {
    await api.deleteNotification(id);
  } catch (err) {
    redirect(notificationsPage('error', messageFor(err)));
  }
  redirect(notificationsPage('saved', 'Notification channel deleted.'));
}
