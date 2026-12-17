import { publicIPv4, USER_AGENT } from '../collection/policy';
import { robotsPolicy } from '../collection/robots';
import { decodeDocument } from '../collection/text';
import { CollectionError } from '../collection/types';
import { trialRobots, trialRssPath } from './trial-endpoint';

export const trialHostname = 'astro-r10br2-fixture.33raccoon33.workers.dev';
const origin = 'https://' + trialHostname;
const feedUrl = origin + trialRssPath;
const nasaHostname = 'www.nasa.gov';
const nasaOrigin = 'https://' + nasaHostname;
const nasaFeed = nasaOrigin + '/news-release/feed/';
const maxBytes = 256 * 1024;
const dnsJsonType =
  /^application\/dns-json(?:\s*;\s*charset\s*=\s*(?:"utf-?8"|utf-?8))?\s*$/;

// IANA-assigned ARIN and RIPE space, narrowed to Cloudflare's published
// IPv6 edge prefixes for this fixed workers.dev endpoint.
export function publicTrialIPv6(raw: string): string | null {
  if (raw.length < 2 || raw.length > 39 || /[^0-9a-f:]/i.test(raw)) return null;
  try {
    const ip = new URL('https://[' + raw + ']/').hostname.slice(1, -1);
    return /^(?:2606:4700:|2a06:98c[0-7]:)/.test(ip) ? ip : null;
  } catch {
    return null;
  }
}

type Rrsets = { a: readonly string[]; aaaa: readonly string[] };
export function approvedRrsets({ a, aaaa }: Rrsets) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(aaaa) ||
    a.length + aaaa.length < 1 ||
    a.length + aaaa.length > 32 ||
    !a.every((ip) => typeof ip === 'string' && publicIPv4(ip))
  )
    throw new CollectionError('dns-protection-unavailable');
  const v6 = aaaa.map((ip) =>
    typeof ip === 'string' ? publicTrialIPv6(ip) : null,
  );
  if (v6.some((ip) => ip === null))
    throw new CollectionError('dns-protection-unavailable');
  return JSON.stringify([[...new Set(a)].sort(), [...new Set(v6)].sort()]);
}

export type TrialIo = {
  resolve(signal: AbortSignal): Promise<Rrsets>;
  fetch(request: Request): Promise<Response>;
};

async function boundedBytes(
  response: Response,
  signal: AbortSignal,
  limit = maxBytes,
) {
  const length = response.headers.get('Content-Length');
  const encoding = response.headers.get('Content-Encoding');
  if (encoding && encoding.toLowerCase() !== 'identity')
    throw new CollectionError('invalid-encoding');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
    throw new CollectionError('body-too-large');
  const reader = response.body?.getReader();
  if (!reader) throw new CollectionError('parse-error');
  const abort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', abort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      size += part.value.length;
      if (size > limit) throw new CollectionError('body-too-large');
      chunks.push(part.value);
    }
  } catch (error) {
    abort();
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
  if (chunks.length === 1 && chunks[0]) return chunks[0];
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

function dnsAddresses(payload: unknown, type: 1 | 28, host: string): string[] {
  const same = (record: unknown) =>
    record !== null &&
    typeof record === 'object' &&
    'name' in record &&
    (record.name === host || record.name === host + '.') &&
    'type' in record &&
    record.type === type;
  if (
    payload === null ||
    typeof payload !== 'object' ||
    !('Status' in payload) ||
    payload.Status !== 0 ||
    !('TC' in payload) ||
    payload.TC !== false ||
    !('Question' in payload) ||
    !Array.isArray(payload.Question) ||
    payload.Question.length !== 1 ||
    !same(payload.Question[0])
  )
    throw new CollectionError('dns-protection-unavailable');
  if (!('Answer' in payload)) return [];
  if (!Array.isArray(payload.Answer) || payload.Answer.length > 32)
    throw new CollectionError('dns-protection-unavailable');
  return payload.Answer.map((answer: unknown) => {
    if (
      !same(answer) ||
      answer === null ||
      typeof answer !== 'object' ||
      !('data' in answer) ||
      typeof answer.data !== 'string'
    )
      throw new CollectionError('dns-protection-unavailable');
    return answer.data;
  });
}

export function trialDnsResolver(
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
  return boundedDnsResolver(trialHostname, fetcher);
}

function boundedDnsResolver(host: string, fetcher: typeof fetch) {
  const dnsQuery = 'https://cloudflare-dns.com/dns-query?name=' + host;
  const dnsUrls = { 1: dnsQuery + '&type=1', 28: dnsQuery + '&type=28' };
  return async (signal: AbortSignal): Promise<Rrsets> => {
    // DoH JSON is UTF-8. Reuse one synchronous decoder for both records.
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
    const resolve = async (type: 1 | 28) => {
      const url = new URL(dnsUrls[type]);
      const response = await fetcher(url, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          Accept: 'application/dns-json',
          'Accept-Encoding': 'identity',
        },
      });
      if (
        response.status !== 200 ||
        response.redirected ||
        (response.url && response.url !== url.href) ||
        !dnsJsonType.test(response.headers.get('Content-Type') ?? '')
      ) {
        void response.body?.cancel().catch(() => {});
        throw new CollectionError('dns-protection-unavailable');
      }
      const bytes = await boundedBytes(response, signal, 8192);
      return dnsAddresses(JSON.parse(decoder.decode(bytes)), type, host);
    };
    try {
      const [a, aaaa] = await Promise.all([resolve(1), resolve(28)]);
      return { a, aaaa };
    } catch {
      throw new CollectionError('dns-protection-unavailable');
    }
  };
}

export async function acquireTrialResponse(
  path: '/robots.txt' | typeof trialRssPath,
  {
    io,
    signal,
    check,
    reserveRequest,
    recordDns,
  }: {
    io: TrialIo;
    signal: AbortSignal;
    check(): Promise<void>;
    reserveRequest(): Promise<boolean>;
    recordDns(snapshot: string, v4: number, v6: number): void;
  },
) {
  return acquireResponse(origin + path, path === '/robots.txt', {
    io,
    signal,
    check,
    reserveRequest,
    recordDns,
  });
}

type Acquisition = Parameters<typeof acquireTrialResponse>[1];

async function acquireResponse(
  url: string,
  robots: boolean,
  { io, signal, check, reserveRequest, recordDns }: Acquisition,
  recheckDns = false,
) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  await check();
  requestSignal.throwIfAborted();
  const rrsets = await io.resolve(requestSignal);
  requestSignal.throwIfAborted();
  const snapshot = approvedRrsets(rrsets);
  recordDns(snapshot, rrsets.a.length, rrsets.aaaa.length);
  // The caller rechecks the current approval while reserving this HTTPS request.
  if (!(await reserveRequest())) throw new CollectionError('budget-exhausted');
  requestSignal.throwIfAborted();
  const request = new Request(url, {
    method: 'GET',
    redirect: 'manual',
    cache: 'no-store',
    signal: requestSignal,
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Encoding': 'identity',
      Accept: robots ? 'text/plain' : 'application/rss+xml',
    },
  });
  let response: Response;
  try {
    response = await io.fetch(request);
  } catch (error) {
    if (requestSignal.aborted) {
      if (!signal.aborted) throw new CollectionError('timeout');
      throw new CollectionError('aborted');
    }
    if (error instanceof TypeError) throw new CollectionError('network-error');
    throw error;
  }
  try {
    if (
      response.redirected ||
      (response.url && response.url !== url) ||
      (response.status >= 300 && response.status < 400)
    )
      throw new CollectionError('unsafe-redirect');
    if (response.status !== 200) throw Error('http-' + response.status);
    const type = response.headers.get('Content-Type') ?? '';
    const bytes = await boundedBytes(response, requestSignal);
    if (
      recheckDns &&
      approvedRrsets(await io.resolve(requestSignal)) !== snapshot
    )
      throw new CollectionError('dns-protection-unavailable');
    if (recheckDns) await check();
    requestSignal.throwIfAborted();
    return { type, text: decodeDocument(bytes, type) };
  } catch (error) {
    if (!response.body?.locked) void response.body?.cancel().catch(() => {});
    throw error;
  }
}

/** One staging-approved Profile B cycle. Received RSS still goes through the R03 item cap. */
export async function readFirstNasaRss(
  approval: import('../release/first-operation').FirstOperation,
  signal: AbortSignal,
  fetcher: typeof fetch = globalThis.fetch,
) {
  signal.throwIfAborted();
  if (!(await approval.startNasa()))
    throw new CollectionError('policy-changed');
  const io: TrialIo = {
    resolve: boundedDnsResolver(nasaHostname, fetcher),
    fetch: (request) => fetcher(request),
  };
  const check = async () => {
    if (!(await approval.nasaActive()))
      throw new CollectionError('policy-changed');
  };
  try {
    let robotsDns = '';
    const robots = await acquireResponse(
      nasaOrigin + '/robots.txt',
      true,
      {
        io,
        signal,
        check,
        reserveRequest: () => approval.reserveNasaRequest(1),
        recordDns(snapshot) {
          robotsDns = snapshot;
        },
      },
      true,
    );
    const { digest } = await import('../collection/text');
    if (
      !/^text\/plain(?:;|$)/i.test(robots.type) ||
      !robotsPolicy(robots.text, nasaFeed).allowed
    )
      throw new CollectionError('robots-denied');
    if (!(await approval.pinNasaRobots(await digest(robots.text))))
      throw new CollectionError('policy-changed');
    const feed = await acquireResponse(
      nasaFeed,
      false,
      {
        io,
        signal,
        check,
        reserveRequest: () => approval.reserveNasaRequest(2),
        recordDns(snapshot) {
          if (snapshot !== robotsDns)
            throw new CollectionError('dns-protection-unavailable');
        },
      },
      true,
    );
    if (!/^(application\/(?:rss\+xml|xml)|text\/xml)(?:;|$)/i.test(feed.type))
      throw new CollectionError('invalid-content-type');
    return feed;
  } catch (error) {
    await approval.stop();
    throw error;
  }
}

export function verifyTrialRobots(text: string) {
  if (text !== trialRobots || !robotsPolicy(text, feedUrl).allowed)
    throw new CollectionError('robots-denied');
}

export function trialFailure(error: unknown, signal: AbortSignal) {
  return error instanceof CollectionError
    ? error.code
    : error instanceof Error && /^http-[1-5][0-9]{2}$/.test(error.message)
      ? error.message
      : signal.aborted
        ? 'aborted'
        : 'network-or-trial-failure';
}
