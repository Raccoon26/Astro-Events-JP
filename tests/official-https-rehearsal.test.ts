import { describe, expect, it, vi } from 'vitest';
import { parseScienceDocument } from '../src/astronomy/ingestion/adapters';
import { SafeHttpCollector } from '../src/collection/http';
import { CollectionError, DEFAULT_LIMITS } from '../src/collection/types';
import {
  officialHttpsRehearsal,
  officialRssScope,
} from '../src/unattended/official-https-rehearsal';
import { NOW } from './collection-fixtures';
import {
  feed,
  feedResponse,
  fixtureApproval,
  fixtureProfile,
  fixtureSource,
  sameDns,
} from './official-https-fixtures';

const { sourceId, url } = officialRssScope;
const signal = () => new AbortController().signal;
const current = async () => {};
const robotsAbsent = () => new Response(null, { status: 404 });

function setup() {
  const resolve = vi.fn(async () => sameDns);
  const fetch = vi.fn(async (request: Request) =>
    new URL(request.url).pathname === '/robots.txt'
      ? robotsAbsent()
      : feedResponse(),
  );
  const io = { mode: 'isolated-fixture', resolve, fetch } as const;
  const transport = officialHttpsRehearsal(sourceId, io);
  return { resolve, fetch, io, transport };
}

function collect(
  transport: ReturnType<typeof officialHttpsRehearsal>,
  constraints = {},
  check = current,
) {
  let now = Date.parse(NOW);
  return new SafeHttpCollector(
    transport,
    fixtureApproval,
    { maxRetries: 0, ...constraints },
    true,
    () => now,
    async (ms) => {
      now += ms;
    },
    check,
  ).fetchDocument(fixtureSource, signal());
}

describe('isolated fixed-source HTTPS policy', () => {
  it('keeps the production transport unavailable and requires a fixed source ID and isolated I/O', async () => {
    const { io, resolve, fetch, transport } = setup();
    for (const unavailable of [
      officialHttpsRehearsal(sourceId),
      officialHttpsRehearsal('an-unregistered-source', io),
    ]) {
      expect(unavailable.assurance).toBe('unavailable');
      await expect(collect(unavailable)).rejects.toMatchObject({
        code: 'dns-protection-unavailable',
      });
    }
    await expect(
      new SafeHttpCollector(transport, fixtureApproval).fetchDocument(
        fixtureSource,
        signal(),
      ),
    ).rejects.toMatchObject({ code: 'dns-protection-unavailable' });
    await expect(
      transport.request(new URL(url), new Headers(), signal()),
    ).rejects.toMatchObject({ code: 'policy-changed' });
    expect(resolve).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    'https://different.example.org/astronomy.rss',
    'https://example.org.evidence.example/astronomy.rss',
    'https://example.org/other.rss',
    'https://example.org/%61stronomy.rss',
    'https://example.org/astronomy.rss?extra=synthetic',
    'https://example.org/astronomy.rss#fragment',
    'https://example.org:8443/astronomy.rss',
    'https://fixture@example.org/astronomy.rss',
    'http://example.org/astronomy.rss',
    'https://127.0.0.1/astronomy.rss',
  ])('blocks the out-of-scope request before DNS (%s)', async (href) => {
    const { resolve, fetch, transport } = setup();
    await expect(
      transport.request(new URL(href), new Headers(), signal(), current),
    ).rejects.toMatchObject({ code: 'invalid-host' });
    expect(resolve).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rebuilds a public GET and passes only validated conditionals on the feed', async () => {
    const { fetch, transport } = setup();
    const supplied = new Headers({
      Authorization: 'fixture-only',
      Cookie: 'fixture-only',
      'X-API-Key': 'fixture-only',
      'User-Agent': 'fixture-only',
      Host: 'elsewhere.example.org',
      'If-None-Match': '"approved-validator"',
      'If-Modified-Since': new Date(NOW).toUTCString(),
    });
    await transport.request(new URL(url), supplied, signal(), current);
    await transport.request(
      new URL('/robots.txt', url),
      supplied,
      signal(),
      current,
    );
    supplied.set('If-None-Match', '*');
    await transport.request(new URL(url), supplied, signal(), current);
    const requests = fetch.mock.calls.map(([request]) => request);
    expect(requests.map((r) => r.url)).toEqual([
      url,
      'https://example.org/robots.txt',
      url,
    ]);
    for (const request of requests) {
      expect(request).toMatchObject({
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        body: null,
      });
      for (const name of ['Authorization', 'Cookie', 'X-API-Key', 'Host'])
        expect(request.headers.has(name)).toBe(false);
      expect(request.headers.get('Accept-Encoding')).toBe('identity');
      expect(request.headers.get('User-Agent')).toMatch(/^AstroEventsJP\//);
    }
    expect(requests[0]?.headers.get('If-None-Match')).toBe(
      '"approved-validator"',
    );
    expect(requests[0]?.headers.get('If-Modified-Since')).toBe(
      new Date(NOW).toUTCString(),
    );
    expect(requests[1]?.headers.has('If-Modified-Since')).toBe(false);
    expect(requests[1]?.headers.has('If-None-Match')).toBe(false);
    expect(requests[2]?.headers.has('If-None-Match')).toBe(false);
  });

  it.each([
    { a: [], aaaa: [] },
    { a: ['127.0.0.1'], aaaa: [] },
    { a: ['10.0.0.1'], aaaa: [] },
    { a: ['169.254.0.1'], aaaa: [] },
    { a: ['192.0.2.1'], aaaa: [] },
    { a: [...sameDns.a, '100.64.0.1'], aaaa: [] },
    { a: sameDns.a, aaaa: ['::1'] },
    { a: sameDns.a, aaaa: ['2606:4700::1'] },
  ])(
    'holds unsafe, incomplete, or mixed DNS results before HTTP',
    async (answer) => {
      const { resolve, fetch, transport } = setup();
      resolve.mockResolvedValue(answer);
      await expect(collect(transport)).rejects.toMatchObject({
        code: 'dns-protection-unavailable',
      });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('latches DNS failure and blocks a change from robots to the document', async () => {
    const { resolve, fetch, transport } = setup();
    resolve.mockResolvedValueOnce(sameDns).mockResolvedValueOnce({
      a: ['8.8.4.4'],
      aaaa: [],
    });
    await expect(collect(transport)).rejects.toMatchObject({
      code: 'dns-protection-unavailable',
    });
    await expect(collect(transport)).rejects.toMatchObject({
      code: 'dns-protection-unavailable',
    });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    const failed = setup();
    failed.resolve.mockRejectedValue(new Error('synthetic DNS failure'));
    await expect(collect(failed.transport)).rejects.toMatchObject({
      code: 'dns-protection-unavailable',
    });
    expect(failed.fetch).not.toHaveBeenCalled();
  });

  it.each([
    [301, 'https://elsewhere.example.org/feed'],
    [302, '/unapproved'],
    [303, ''],
    [307, url],
    [308, '/robots.txt'],
  ] as const)(
    'rejects redirect %s without following or retrying it',
    async (status, location) => {
      const { transport, fetch } = setup();
      fetch.mockResolvedValueOnce(robotsAbsent()).mockResolvedValueOnce(
        new Response(null, {
          status,
          headers: location ? { Location: location } : {},
        }),
      );
      await expect(collect(transport)).rejects.toMatchObject({
        code: 'unsafe-redirect',
      });
      expect(fetch.mock.calls.map(([request]) => request.url)).toEqual([
        'https://example.org/robots.txt',
        url,
      ]);
    },
  );

  it('allows a genuine 304 and rejects responses claiming a different final URL', async () => {
    const { transport, fetch } = setup();
    fetch
      .mockResolvedValueOnce(robotsAbsent())
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    await expect(collect(transport)).resolves.toMatchObject({ status: 304 });
    const changed = feedResponse();
    Object.defineProperty(changed, 'url', {
      value: 'https://elsewhere.example.org/feed',
    });
    fetch.mockResolvedValueOnce(changed);
    await expect(collect(transport)).rejects.toMatchObject({
      code: 'unsafe-redirect',
    });
  });

  it('does not dispatch after the grant changes during resolution', async () => {
    const { resolve, fetch, transport } = setup();
    let currentGrant = true;
    resolve.mockImplementation(async () => {
      currentGrant = false;
      return sameDns;
    });
    await expect(
      collect(transport, {}, async () => {
        if (!currentGrant) throw new CollectionError('policy-changed');
      }),
    ).rejects.toMatchObject({ code: 'policy-changed' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('expires a pending resolution and prevents a late callback from dispatching HTTP', async () => {
    const { resolve, fetch, transport } = setup();
    let resolved: (answer: typeof sameDns) => void = () => {};
    resolve.mockImplementation(
      () =>
        new Promise((done) => {
          resolved = done;
        }),
    );
    await expect(collect(transport, { timeoutMs: 25 })).rejects.toMatchObject({
      code: 'timeout',
    });
    resolved(sameDns);
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [feedResponse(feed, { 'Content-Encoding': 'gzip' }), 'invalid-encoding'],
    [
      feedResponse(feed, {
        'Content-Length': String(DEFAULT_LIMITS.maxBytes + 1),
      }),
      'body-too-large',
    ],
    [feedResponse('x'.repeat(DEFAULT_LIMITS.maxBytes + 1)), 'body-too-large'],
    [
      feedResponse('<html>synthetic</html>', { 'Content-Type': 'text/html' }),
      'invalid-content-type',
    ],
  ] as const)(
    'rejects oversized, compressed or wrong-format responses',
    async (response, code) => {
      const { transport, fetch } = setup();
      fetch
        .mockResolvedValueOnce(robotsAbsent())
        .mockResolvedValueOnce(response);
      await expect(collect(transport)).rejects.toMatchObject({ code });
    },
  );

  it('keeps a DTD-bearing fixture out of parsed results', async () => {
    const { transport, fetch } = setup();
    fetch
      .mockResolvedValueOnce(robotsAbsent())
      .mockResolvedValueOnce(feedResponse(`<!DOCTYPE rss>${feed}`));
    const page = await collect(transport);
    expect(() =>
      parseScienceDocument(
        page.content,
        page.contentType,
        page.url,
        fixtureProfile,
        'news',
      ),
    ).toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
