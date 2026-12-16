import http from 'node:http';
import https from 'node:https';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import type { PhaseTimings } from './types.js';

/**
 * A GET request that measures where the time went: following redirects, DNS lookup, TCP connect,
 * TLS handshake, waiting for the server's first byte, and downloading the body. Node's fetch can't
 * report these separately, so this uses node:http directly, with a fresh connection every time so
 * each check pays for DNS, connect and TLS the way a first-time visitor does.
 */

const MAX_REDIRECTS = 10;
/** Bodies kept for the keyword check are cut here; the rest is still downloaded and timed. */
const MAX_BODY_BYTES = 5 * 1024 * 1024;

export interface TimedResponse {
  status: number;
  /** Decoded body as text; only read when asked for */
  body: string | null;
  timings: PhaseTimings;
}

/** A failed request, with whatever phases finished before it failed. */
export class TimedRequestError extends Error {
  constructor(
    message: string,
    readonly timings: PhaseTimings,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function emptyTimings(): PhaseTimings {
  return { redirect_ms: null, dns_ms: null, connect_ms: null, tls_ms: null, wait_ms: null, download_ms: null, render_ms: null };
}

interface Hop {
  status: number;
  location: string | null;
  body: string | null;
  totalMs: number;
  phases: PhaseTimings;
}

export async function timedGet(
  url: string,
  opts: { headers: Record<string, string>; readBody: boolean; signal: AbortSignal },
): Promise<TimedResponse> {
  let current = new URL(url);
  let redirectMs = 0;

  for (let hops = 0; ; hops++) {
    let hop: Hop;
    try {
      hop = await requestOnce(current, opts.headers, opts.readBody, opts.signal);
    } catch (err) {
      if (err instanceof TimedRequestError && hops > 0) err.timings.redirect_ms = Math.round(redirectMs);
      throw err;
    }

    const isRedirect = hop.status >= 300 && hop.status < 400 && hop.status !== 304 && hop.location !== null;
    if (!isRedirect) {
      return {
        status: hop.status,
        body: hop.body,
        timings: { ...hop.phases, redirect_ms: hops > 0 ? Math.round(redirectMs) : null },
      };
    }
    if (hops >= MAX_REDIRECTS) {
      throw new TimedRequestError(`More than ${MAX_REDIRECTS} redirects`, { ...hop.phases, redirect_ms: Math.round(redirectMs) });
    }
    redirectMs += hop.totalMs;
    current = new URL(hop.location!, current);
  }
}

function requestOnce(url: URL, headers: Record<string, string>, readBody: boolean, signal: AbortSignal): Promise<Hop> {
  const phases = emptyTimings();
  const mod = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
  if (!mod) return Promise.reject(new TimedRequestError(`Unsupported address scheme ${url.protocol}`, phases));

  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    let lookupAt: number | null = null;
    let connectAt: number | null = null;
    let secureAt: number | null = null;
    let responseAt: number | null = null;
    const ms = (a: number, b: number) => Math.max(0, Math.round(b - a));

    const fail = (err: unknown) => {
      const e = err as NodeJS.ErrnoException;
      const message = e?.code && e.message && !e.message.startsWith(e.code) ? `${e.code}: ${e.message}` : String(e?.message ?? err);
      reject(new TimedRequestError(message, phases, e?.code));
    };

    const req = mod.request(
      url,
      {
        method: 'GET',
        agent: false, // a new connection per check, never a reused one
        signal,
        headers: { 'accept-encoding': 'gzip, deflate, br', ...headers },
      },
      (res) => {
        responseAt = performance.now();
        phases.wait_ms = ms(secureAt ?? connectAt ?? lookupAt ?? t0, responseAt);

        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : null;
        const keep = readBody && !(status >= 300 && status < 400 && location);

        let stream: Readable = res;
        if (keep) {
          const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
          if (encoding === 'gzip' || encoding === 'x-gzip') stream = res.pipe(zlib.createGunzip());
          else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
          else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        }

        const chunks: Buffer[] = [];
        let kept = 0;
        stream.on('data', (chunk: Buffer) => {
          if (!keep || kept >= MAX_BODY_BYTES) return;
          chunks.push(chunk);
          kept += chunk.length;
        });
        stream.on('error', fail);
        res.on('error', fail);
        stream.on('end', () => {
          const end = performance.now();
          phases.download_ms = ms(responseAt!, end);
          resolve({
            status,
            location,
            body: keep ? Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8') : null,
            totalMs: end - t0,
            phases,
          });
        });
      },
    );

    req.on('socket', (socket) => {
      socket.once('lookup', () => {
        lookupAt = performance.now();
        phases.dns_ms = ms(t0, lookupAt);
      });
      socket.once('connect', () => {
        connectAt = performance.now();
        phases.dns_ms ??= 0; // an IP address needs no lookup
        phases.connect_ms = ms(lookupAt ?? t0, connectAt);
      });
      socket.once('secureConnect', () => {
        secureAt = performance.now();
        phases.tls_ms = ms(connectAt ?? t0, secureAt);
      });
    });
    req.on('error', fail);
    req.end();
  });
}
