import { publicIPv4, USER_AGENT } from '../collection/policy';
import {
  CollectionError,
  DEFAULT_LIMITS,
  type Transport,
  unavailableTransport,
} from '../collection/types';

// IANA example domain. The production registry has no Profile B entries.
export const officialRssScope = Object.freeze({
  sourceId: 'r10br-official-rss-fixture',
  lane: 'astronomy',
  kind: 'news',
  url: 'https://example.org/astronomy.rss',
} as const);
const { hostname, origin } = new URL(officialRssScope.url);
const robotsUrl = `${origin}/robots.txt`;

interface OfficialHttpsFixture {
  readonly mode: 'isolated-fixture';
  /** Both RRsets must be complete. Empty AAAA explicitly means no AAAA records. */
  resolve(
    hostname: string,
    signal: AbortSignal,
  ): Promise<{ a: readonly string[]; aaaa: readonly string[] }>;
  fetch(request: Request): Promise<Response>;
}

function outboundHeaders(supplied: Headers, robots: boolean) {
  const headers = new Headers({
    'User-Agent': USER_AGENT,
    Accept: robots ? 'text/plain' : 'application/rss+xml, application/xml',
    'Accept-Encoding': 'identity',
  });
  if (robots) return headers;
  const etag = supplied.get('If-None-Match');
  if (etag && /^(?:W\/)?"[\x21\x23-\x7e]{0,508}"$/.test(etag))
    headers.set('If-None-Match', etag);
  const modified = supplied.get('If-Modified-Since');
  if (
    modified &&
    modified.length === 29 &&
    new Date(modified).toUTCString() === modified
  )
    headers.set('If-Modified-Since', modified);
  return headers;
}

/** Create one instance per isolated attempt. Only SafeHttpCollector consumes its body. */
export function officialHttpsRehearsal(
  sourceId: string,
  io?: OfficialHttpsFixture,
): Transport {
  if (sourceId !== officialRssScope.sourceId || io?.mode !== 'isolated-fixture')
    return unavailableTransport;

  let previousAddresses: string | undefined;
  let dnsHeld = false;
  return {
    assurance: 'fixture',
    async request(url, inputHeaders, signal, checkCurrent) {
      const robots = url.href === robotsUrl;
      const target = robots ? robotsUrl : officialRssScope.url;
      if (url.href !== target) throw new CollectionError('invalid-host');
      if (!checkCurrent) throw new CollectionError('policy-changed');
      signal.throwIfAborted();
      if (dnsHeld) throw new CollectionError('dns-protection-unavailable');
      try {
        const { a, aaaa } = await io.resolve(hostname, signal);
        signal.throwIfAborted();
        if (
          !Array.isArray(a) ||
          !Array.isArray(aaaa) ||
          !a.length ||
          a.length > 32 ||
          aaaa.length ||
          !a.every(publicIPv4)
        )
          throw new CollectionError('dns-protection-unavailable');
        const addresses = [...new Set(a)].sort().join(',');
        if (previousAddresses !== undefined && previousAddresses !== addresses)
          throw new CollectionError('dns-protection-unavailable');
        previousAddresses = addresses;
      } catch {
        dnsHeld = true;
        throw new CollectionError('dns-protection-unavailable');
      }
      // Re-read the lease and approval after asynchronous DNS, before dispatch.
      await checkCurrent();
      signal.throwIfAborted();
      const result = await io.fetch(
        new Request(target, {
          method: 'GET',
          headers: outboundHeaders(inputHeaders, robots),
          redirect: 'manual',
          cache: 'no-store',
          signal,
        }),
      );
      const reject = (error: CollectionError) => {
        void result.body?.cancel().catch(() => {});
        throw error;
      };
      if (signal.aborted) return reject(new CollectionError('aborted'));
      if (
        result.redirected ||
        result.type !== 'default' ||
        (result.url && result.url !== target) ||
        (result.status >= 300 && result.status < 400 && result.status !== 304)
      )
        return reject(new CollectionError('unsafe-redirect'));
      const encoding = result.headers.get('Content-Encoding');
      if (encoding !== null && encoding.toLowerCase() !== 'identity')
        return reject(new CollectionError('invalid-encoding'));
      const length = result.headers.get('Content-Length');
      if (
        result.status === 200 &&
        length !== null &&
        (!/^\d+$/.test(length) || Number(length) > DEFAULT_LIMITS.maxBytes)
      )
        return reject(new CollectionError('body-too-large'));
      return { response: result, decoded: true };
    },
  };
}
