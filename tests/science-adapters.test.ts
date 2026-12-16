import { describe, expect, it } from 'vitest';
import { contentKinds, type DetailByKind } from '../src/astronomy/contracts';
import { parseScienceDocument } from '../src/astronomy/ingestion/adapters';
import { identify, toAstronomyDraft } from '../src/astronomy/ingestion/draft';
import {
  scienceSourceCandidates,
  syntheticReferenceProfile,
} from '../src/astronomy/ingestion/sources';

const at = '2026-11-30T00:00:00.000Z';
const until = '2026-12-02T00:00:00.000Z';
const base = 'https://fixture.example.org/science';
const details: DetailByKind = {
  news: { occurredOn: null },
  research: {
    identifiers: { doi: null, arxiv: '2612.00001v2' },
    review: 'preprint',
    publishedVersion: 'v2',
  },
  'official-photo': {
    featuredMediaId: 'media-1',
    captionJa: null,
    objectIds: [],
  },
  'celestial-object': {
    identifiers: [{ catalog: 'M', designation: '99' }],
    aliases: ['合成天体'],
    classification: null,
    constellation: null,
    distanceClaimId: 'claim-1',
    sizeClaimId: null,
  },
  fact: { topic: '天文用語', limitationsJa: null },
  history: {
    date: { precision: 'year', value: '1900' },
    calendar: 'gregorian',
    historicalLabelJa: null,
  },
  mission: { missionId: 'demo-1', milestone: 'delayed', launchWindow: null },
  phenomenon: {
    window: { start: at, end: until },
    visibilityJa: null,
    region: null,
  },
  'space-weather': {
    productId: 'demo',
    mode: 'forecast',
    issuedAt: at,
    window: { start: at, end: until },
    metricClaimIds: ['claim-1'],
  },
  'observing-guide': {
    topic: '観測入門',
    level: 'beginner',
    conditionsJa: null,
  },
  'seasonal-target': {
    objectIds: ['demo-object'],
    months: [1, 12],
    region: '日本',
    conditionsJa: null,
  },
  equipment: {
    manufacturer: '試験メーカー',
    model: 'DEMO-1',
    specificationClaimIds: ['claim-1'],
  },
};
const entry = {
  key: 'synthetic-1',
  url: base + '/article',
  title: '合成観測',
  original: '<p>Source prose</p><script>omitted</script>',
  language: 'en',
  publisher: '合成機関',
  detail: details.news,
  published: '2026-12-01T03:00:00+09:00',
};
const reference = (overrides = {}, next?: string) =>
  JSON.stringify({
    schemaVersion: 1,
    entries: [{ ...entry, ...overrides }],
    next,
  });
const parse = (body: string, url = base, signal?: AbortSignal) =>
  parseScienceDocument(
    body,
    'application/json',
    url,
    syntheticReferenceProfile,
    'news',
    signal,
  );
const atom = (suffix = 'v2') =>
  '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:os="http://a9.com/-/spec/opensearch/1.1/">' +
  '<os:startIndex>0</os:startIndex><os:itemsPerPage>2</os:itemsPerPage><os:totalResults>2</os:totalResults>' +
  '<entry><id>http://arxiv.org/abs/2612.00001' +
  suffix +
  '</id><title>合成論文</title>' +
  '<summary>Preprint abstract.</summary><author><name>合成研究者</name></author>' +
  '<published>2026-12-01T00:00:00Z</published></entry></feed>';

describe('synthetic astronomy format contracts', () => {
  it('keeps APOD preview, original and official image page separate without granting rights', () => {
    const profile = scienceSourceCandidates.find(
      ({ id }) => id === 'nasa-apod',
    )!.profile;
    const parsePhoto = (hdurl: string) =>
      parseScienceDocument(
        JSON.stringify({
          date: '2026-12-01',
          title: '合成画像',
          media_type: 'image',
          copyright: 'Fixture owner',
          url: 'https://apod.nasa.gov/fixture-small.jpg',
          hdurl,
        }),
        'application/json',
        profile.documentOrigin + profile.documentPaths[0],
        profile,
        'official-photo',
      ).items[0];
    expect(
      parsePhoto('https://apod.nasa.gov/fixture-original.jpg')?.image,
    ).toMatchObject({
      representativeUrl: 'https://apod.nasa.gov/fixture-small.jpg',
      originalUrl: 'https://apod.nasa.gov/fixture-original.jpg',
      pageUrl: 'https://apod.nasa.gov/apod/ap261201.html',
      rights: 'restricted',
    });
    for (const invalid of [
      'https://example.invalid/original.jpg',
      'https://apod.nasa.gov/large.jpg?token=fixture',
    ]) {
      expect(parsePhoto(invalid)?.image?.originalUrl).toBeNull();
    }
  });
  it.each(contentKinds)(
    'maps %s evidence into an unpublished R01 draft',
    async (kind) => {
      const body = reference({
        detail: details[kind],
        image: {
          url: '/science/photo',
          credit: '撮影者',
          licenseHint: 'CC BY 4.0',
          instrument: '合成望遠鏡',
        },
        measurements: [
          {
            label: '測定値',
            quantity: { value: 12.5, unit: 'pc', uncertainty: 0.2 },
          },
        ],
      });
      const item = parseScienceDocument(
        body,
        'application/json',
        base,
        syntheticReferenceProfile,
        kind,
      ).items[0];
      expect(item).toBeDefined();
      if (!item) throw new Error('Missing fixture item');
      const identity = await identify(item, 'fixture-source', kind);
      const draft = toAstronomyDraft(
        {
          ...item,
          ...identity,
          sourceId: 'fixture-source',
          kind,
          sourceClass: 'editorial',
          approval: 'a'.repeat(64),
          captureId: 'capture-1',
          captureUrl: base,
          parserVersion: 'dev-r03-1',
          fetchedAt: Date.parse(until),
          change: 'new',
        },
        {
          titleJa: '合成タイトル',
          summaryJa: '合成の日本語原稿です。',
          textOrigin: 'original-editorial',
        },
      );
      expect(item.originalText).toBe('Source prose');
      expect(item.image).toMatchObject({ rights: 'unknown', credit: '撮影者' });
      expect(draft).toMatchObject({
        ok: true,
        content: {
          kind,
          review: 'draft',
          verification: null,
          textRights: [],
          claims: [{ verification: 'unknown' }],
          media: [
            {
              originalUrl: null,
              thumbnailUrl: null,
              rights: [],
              instrument: '合成望遠鏡',
            },
          ],
        },
      });
    },
  );

  it.each(
    scienceSourceCandidates.map((source) => ({
      ...source,
      name: source.publisher,
    })),
  )(
    '$name parses a representative fixture with no source approval',
    ({ profile, enabled, approval }) => {
      const url = profile.documentOrigin + profile.documentPaths[0];
      const kind = profile.kinds[0];
      if (!kind) throw new Error('Missing fixture kind');
      let body: string, mime: string;
      switch (profile.adapter) {
        case 'rss':
          mime = 'application/rss+xml';
          body =
            '<rss version="2.0"><channel><item><guid>provider-demo</guid><title>合成ニュース</title>' +
            '<link>' +
            profile.documentOrigin +
            '/demo</link><pubDate>Tue, 01 Dec 2026 00:00:00 GMT</pubDate>' +
            '</item></channel></rss>';
          break;
        case 'arxiv':
          mime = 'application/atom+xml';
          body = atom();
          break;
        case 'apod':
          mime = 'application/json';
          body = JSON.stringify({
            title: '合成画像',
            date: '2026-12-01',
            media_type: 'image',
            copyright: 'Fixture photographer',
            url: 'https://apod.nasa.gov/fixture.jpg',
          });
          break;
        case 'nasa-media':
          mime = 'application/json';
          body = JSON.stringify({
            collection: {
              version: '1.0',
              items: [
                {
                  data: [
                    {
                      nasa_id: 'FIXTURE',
                      title: '合成画像',
                      media_type: 'image',
                    },
                  ],
                  links: [
                    {
                      rel: 'preview',
                      render: 'image',
                      href: 'https://images-assets.nasa.gov/fixture.jpg',
                    },
                  ],
                },
              ],
            },
          });
          break;
        case 'swpc-kp':
          mime = 'application/json';
          body = JSON.stringify([
            ['time_tag', 'Kp', 'a_running', 'station_count'],
            ['2026-12-01 00:00:00.000', '1.67', '3', '8'],
          ]);
          break;
        default:
          mime = 'text/html';
          body =
            '<html lang="ja"><head><link rel="canonical" href="' +
            url +
            '"><meta property="og:title" content="合成ニュース"><meta name="description" content="試験資料"></head></html>';
      }
      const result = parseScienceDocument(body, mime, url, profile, kind);
      expect(enabled).toBe(false);
      expect(approval).toBeNull();
      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.title).toBeTruthy();
      if (profile.adapter === 'apod')
        expect(result.items[0]).toMatchObject({
          image: { rights: 'restricted', credit: 'Fixture photographer' },
          published: { precision: 'day', value: '2026-12-01' },
        });
      if (profile.adapter === 'swpc-kp')
        expect(result.items[0]).toMatchObject({
          detail: null,
          measurements: [{ quantity: { value: 1.67, unit: 'Kp' } }],
        });
      if (profile.adapter === 'arxiv')
        expect(result).toMatchObject({
          nextUrl: url + '?start=1',
          items: [{ externalId: '2612.00001', documentVersion: 'v2' }],
        });
    },
  );

  it.each([
    '{',
    '<rss>',
    '{"schemaVersion":2,"entries":[]}',
    '{"schemaVersion":1,"entries":[null]}',
  ])('rejects invalid JSON and version drift (%s)', (value) =>
    expect(() => parse(value)).toThrow(),
  );
  it('blocks DTDs and malformed XML in the shared XML reader', () => {
    const nasa = scienceSourceCandidates.find((x) => x.id === 'nasa');
    if (!nasa) throw new Error('Missing fixture source');
    for (const value of [
      '<!DOCTYPE rss><rss><channel/></rss>',
      '<rss><channel></rss>',
    ])
      expect(() =>
        parseScienceDocument(
          value,
          'application/xml',
          'https://www.nasa.gov/news-release/feed/',
          nasa.profile,
          'news',
        ),
      ).toThrow();
  });
  it('holds canonical-free HTML and avoids script-only metadata', () => {
    const naoj = scienceSourceCandidates.find((x) => x.id === 'naoj');
    if (!naoj) throw new Error('Missing fixture source');
    const body =
      '<html><head><script>\"og:title\": \"synthetic\"</script></head></html>';
    expect(() =>
      parseScienceDocument(
        body,
        'text/html',
        'https://www.nao.ac.jp/news/demo',
        naoj.profile,
        'news',
      ),
    ).toThrow();
  });
  it('separates canonical, article dates and representative image without inventing an original', () => {
    const profile = scienceSourceCandidates.find(
      (x) => x.id === 'esa-hubble',
    )!.profile;
    const url = 'https://esahubble.org/news/demo';
    const representative = 'https://cdn.esahubble.org/images/demo.jpg';
    const body = `<html lang="ja"><head><link rel="canonical" href="${url}">
      <meta property="og:title" content="合成ニュース"><meta property="og:image:secure_url" content="${representative}">
      <meta name="image:credit" content="Fixture credit"></head><body>
      <time itemprop="datePublished" datetime="2026-11-01"></time><article>
      <time itemprop="datePublished" datetime="2026-12-01"></time>
      <time itemprop="dateModified" datetime="2026-12-02T09:00:00+09:00"></time></article></body></html>`;
    const read = (html: string) =>
      parseScienceDocument(html, 'text/html', url, profile, 'news').items[0];
    expect(read(body)).toMatchObject({
      originalUrl: url,
      published: { precision: 'day', value: '2026-12-01' },
      modified: { precision: 'instant', value: '2026-12-02T00:00:00.000Z' },
      image: {
        pageUrl: url,
        representativeUrl: representative,
        originalUrl: null,
        credit: 'Fixture credit',
        rights: 'unknown',
      },
    });
    expect(
      read(
        body.replace(
          '</article>',
          '<time itemprop="datePublished" datetime="2026-12-03"></time></article>',
        ),
      )?.published,
    ).toBeNull();
  });
  it('rejects oversize payload, pre-cancelled work and invalid byte encoding', () => {
    expect(() => parse('星'.repeat(90_000))).toThrow('body-too-large');
    expect(() => parse(reference(), base, AbortSignal.abort())).toThrow(
      'aborted',
    );
    expect(() =>
      parseScienceDocument(
        new Uint8Array([0xff, 0xfe]),
        'application/json',
        base,
        syntheticReferenceProfile,
        'news',
      ),
    ).toThrow('invalid-encoding');
  });
  it('uses the existing decoder for Shift-JIS source text', () => {
    const sample = reference({
      title: 'MARKER',
      original: null,
      publisher: null,
    });
    const [before = '', after = ''] = sample.split('MARKER');
    const bytes = new Uint8Array([
      ...new TextEncoder().encode(before),
      0x93,
      0xfa,
      0x96,
      0x7b,
      ...new TextEncoder().encode(after),
    ]);
    expect(
      parseScienceDocument(
        bytes,
        'application/json; charset=Shift_JIS',
        base,
        syntheticReferenceProfile,
        'news',
      ).items[0]?.title,
    ).toBe('日本');
  });
  it('normalizes explicit JST but preserves an invalid or ambiguous date as unknown', () => {
    expect(parse(reference()).items[0]?.published).toMatchObject({
      value: '2026-11-30T18:00:00.000Z',
    });
    for (const date of [
      '2026-02-31',
      '2026-12-01 12:00',
      '2026-02-31T00:00:00Z',
    ])
      expect(parse(reference({ published: date })).items[0]?.published).toEqual(
        { raw: date, value: null, precision: 'unknown' },
      );
  });
  it.each([
    'https://other.example.org/science?page=2&category=news',
    '/other?page=2&category=news',
    '?page=1&category=news',
    '?page=2&category=research',
    '?page=2&page=3&category=news',
    '?page=2&category=news&extra=1',
  ])('blocks pagination scope or progress drift (%s)', (next) => {
    expect(() =>
      parse(reference({}, next), base + '?page=1&category=news'),
    ).toThrow();
  });
  it('generates a bounded same-scope page cursor', () => {
    expect(
      parse(
        reference({}, '?page=2&category=news'),
        base + '?page=1&category=news',
      ).nextUrl,
    ).toBe(base + '?page=2&category=news');
  });
  it('retains metadata only for a scoped image with no credential-bearing URLs', () => {
    for (const url of [
      'https://elsewhere.example.org/p',
      '/science/photo?api_key=fixture',
      '/science/photo?token=fixture',
    ])
      expect(parse(reference({ image: { url } })).items[0]?.image).toBeNull();
    expect(() => parse(reference(), base + '?api_key=fixture')).toThrow();
  });
});
