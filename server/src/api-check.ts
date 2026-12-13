import { evaluate, parseAssertions } from './assertions.js';
import type { CheckResult, Endpoint } from './types.js';

type EndpointTarget = Pick<
  Endpoint,
  'method' | 'url' | 'headers' | 'body' | 'expected_status' | 'assertions' | 'max_response_ms'
>;

/** Responses larger than this are not read in full; JSON checks fail on them. */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

async function readLimited(res: Response): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function describeFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    const code = (cause as NodeJS.ErrnoException).code;
    return code ? `${code}: ${cause.message}` : cause.message;
  }
  return err.message;
}

/** Calls the endpoint once and checks status, response time and JSON. Never throws. */
export async function runEndpointCheck(endpoint: EndpointTarget, timeoutMs: number): Promise<CheckResult> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const parsed = parseAssertions(endpoint.assertions);
  if ('error' in parsed) return { ok: false, statusCode: null, responseMs: null, error: parsed.error };

  try {
    const headers: Record<string, string> = {
      'user-agent': 'SiteWatch/1.0 (API check)',
      accept: 'application/json, */*;q=0.5',
      ...endpoint.headers,
    };
    const hasBody = endpoint.body !== null && endpoint.body !== '' && !['GET', 'HEAD'].includes(endpoint.method);
    if (hasBody && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) {
      headers['content-type'] = 'application/json';
    }

    const res = await fetch(endpoint.url, {
      method: endpoint.method,
      headers,
      body: hasBody ? endpoint.body : undefined,
      redirect: 'follow',
      signal: controller.signal,
    });

    const needsBody = parsed.assertions.length > 0;
    const text = needsBody ? await readLimited(res) : (await res.body?.cancel(), '');
    const responseMs = elapsed();
    const fail = (error: string): CheckResult => ({ ok: false, statusCode: res.status, responseMs, error });

    const statusOk = endpoint.expected_status !== null ? res.status === endpoint.expected_status : res.ok;
    if (!statusOk) return fail(`Answered HTTP ${res.status}`);

    if (endpoint.max_response_ms !== null && responseMs > endpoint.max_response_ms) {
      return fail(`Took ${responseMs} ms, limit is ${endpoint.max_response_ms} ms`);
    }

    if (needsBody) {
      if (text === null) return fail(`Response is larger than ${MAX_BODY_BYTES / 1024 / 1024} MB`);
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return fail('Response is not valid JSON');
      }
      for (const assertion of parsed.assertions) {
        const problem = evaluate(assertion, json);
        if (problem) return fail(problem);
      }
    }

    return { ok: true, statusCode: res.status, responseMs, error: null };
  } catch (err) {
    if (controller.signal.aborted) {
      return { ok: false, statusCode: null, responseMs: timeoutMs, error: `Timed out after ${timeoutMs} ms` };
    }
    return { ok: false, statusCode: null, responseMs: elapsed(), error: describeFetchError(err) };
  } finally {
    clearTimeout(timer);
  }
}
