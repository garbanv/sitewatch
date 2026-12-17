import type {
  ChecksResponse,
  Collection,
  CollectionInput,
  Endpoint,
  EndpointInput,
  Page,
  PageInput,
  ErrorsResponse,
  Incident,
  NotificationChannel,
  SiteChannel,
  NotificationChannelInput,
  RangeKey,
  RumResponse,
  SiteDetail,
  SiteInput,
  SiteSummary,
} from './types';

const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the Express API with the admin token. Only ever runs on the Next.js server. */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = process.env.ADMIN_TOKEN;
  if (!token) throw new Error('ADMIN_TOKEN is not set');

  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (init.body) headers['content-type'] = 'application/json';

  const res = await fetch(`${API_URL}${path}`, { ...init, headers, cache: 'no-store' });

  if (!res.ok) {
    let message = res.statusText || `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // response had no JSON body
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listSites: () => request<SiteSummary[]>('/api/sites'),
  getSite: (id: string) => request<SiteDetail>(`/api/sites/${id}`),
  createSite: (input: SiteInput) =>
    request<SiteDetail>('/api/sites', { method: 'POST', body: JSON.stringify(input) }),
  updateSite: (id: string, input: Partial<SiteInput>) =>
    request<SiteDetail>(`/api/sites/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteSite: (id: string) => request<void>(`/api/sites/${id}`, { method: 'DELETE' }),
  checks: (id: string, range: RangeKey) => request<ChecksResponse>(`/api/sites/${id}/checks?range=${range}`),
  rum: (id: string, range: RangeKey) => request<RumResponse>(`/api/sites/${id}/rum?range=${range}`),
  errors: (id: string, range: RangeKey) => request<ErrorsResponse>(`/api/sites/${id}/errors?range=${range}`),
  incidents: (id: string) => request<Incident[]>(`/api/sites/${id}/incidents`),
  endpoints: (id: string, range: RangeKey) =>
    request<{ range: RangeKey; endpoints: Endpoint[] }>(`/api/sites/${id}/endpoints?range=${range}`),
  createEndpoint: (siteId: string, input: EndpointInput) =>
    request<Endpoint>(`/api/sites/${siteId}/endpoints`, { method: 'POST', body: JSON.stringify(input) }),
  updateEndpoint: (siteId: string, endpointId: string, input: EndpointInput) =>
    request<Endpoint>(`/api/sites/${siteId}/endpoints/${endpointId}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteEndpoint: (siteId: string, endpointId: string) =>
    request<void>(`/api/sites/${siteId}/endpoints/${endpointId}`, { method: 'DELETE' }),
  pages: (id: string, range: RangeKey) => request<{ range: RangeKey; pages: Page[] }>(`/api/sites/${id}/pages?range=${range}`),
  createPage: (siteId: string, input: PageInput) =>
    request<Page>(`/api/sites/${siteId}/pages`, { method: 'POST', body: JSON.stringify(input) }),
  updatePage: (siteId: string, pageId: string, input: PageInput) =>
    request<Page>(`/api/sites/${siteId}/pages/${pageId}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deletePage: (siteId: string, pageId: string) => request<void>(`/api/sites/${siteId}/pages/${pageId}`, { method: 'DELETE' }),
  collections: (id: string) => request<{ collections: Collection[] }>(`/api/sites/${id}/collections`),
  createCollection: (siteId: string, input: CollectionInput) =>
    request<Collection>(`/api/sites/${siteId}/collections`, { method: 'POST', body: JSON.stringify(input) }),
  updateCollection: (siteId: string, collectionId: string, input: CollectionInput) =>
    request<Collection>(`/api/sites/${siteId}/collections/${collectionId}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteCollection: (siteId: string, collectionId: string) =>
    request<void>(`/api/sites/${siteId}/collections/${collectionId}`, { method: 'DELETE' }),
  notifications: () => request<NotificationChannel[]>('/api/notifications'),
  createNotification: (input: NotificationChannelInput) =>
    request<NotificationChannel>('/api/notifications', { method: 'POST', body: JSON.stringify(input) }),
  updateNotification: (id: string, input: NotificationChannelInput) =>
    request<NotificationChannel>(`/api/notifications/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteNotification: (id: string) => request<void>(`/api/notifications/${id}`, { method: 'DELETE' }),
  siteNotifications: (siteId: string) => request<SiteChannel[]>(`/api/sites/${siteId}/notifications`),
  setSiteNotification: (siteId: string, channelId: string, on: boolean) =>
    request<void>(`/api/sites/${siteId}/notifications/${channelId}`, { method: 'PUT', body: JSON.stringify({ on }) }),
  checkSiteNow: (id: string) => request<void>(`/api/sites/${id}/check`, { method: 'POST' }),
  testNotification: (id: string) => request<{ ok: true }>(`/api/notifications/${id}/test`, { method: 'POST' }),
};
