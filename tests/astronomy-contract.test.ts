import { describe, expect, it } from 'vitest';
import {
  type AstronomyContent,
  type CurrentPolicy,
  contentKinds,
  type DetailByKind,
  type Right,
} from '../src/astronomy/contracts';
import { decodeAstronomyContent } from '../src/astronomy/decode';
import {
  mediaDisclosure,
  notificationIntent,
  publicationDecision,
  publicContent,
  searchResult,
  sourceLink,
} from '../src/astronomy/disclosure';

// The IDs, claims, media and grants are synthetic fixtures.
const start = '2026-12-01T00:00:00.000Z',
  now = '2026-12-02T00:00:00.000Z',
  end = '2026-12-03T00:00:00.000Z';
const url = 'https://museum.example.org/catalog';
const right: Right = {
  channel: 'app',
  action: 'republish',
  status: 'permitted',
  checkedAt: start,
  expiresAt: end,
  evidenceUrl: url,
  credit: '合成資料',
};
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
  phenomenon: { window: { start, end }, visibilityJa: null, region: null },
  'space-weather': {
    productId: 'demo',
    mode: 'forecast',
    issuedAt: start,
    window: { start, end },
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
function fixture(): Extract<AstronomyContent, { kind: 'news' }> {
  return {
    version: 1,
    id: 'synthetic-article',
    kind: 'news',
    locale: 'ja-JP',
    titleJa: '合成見本',
    summaryJa: '検証契約用の合成資料です。',
    textOrigin: 'original-editorial',
    review: 'verified',
    publishedAt: start,
    verification: { checkedAt: start, validUntil: end, ruleVersion: '1' },
    revision: {
      number: 1,
      previous: null,
      change: 'initial',
      reasonJa: null,
      evidenceIds: ['museum'],
      updatedAt: start,
    },
    primarySourceId: 'museum',
    sources: [
      {
        id: 'museum',
        policyVersion: 'a',
        documentVersion: 'w1',
        sourceClass: 'institutional-release',
        originalUrl: url,
        publisher: '合成機関',
        locator: '表 1',
        checkedAt: start,
      },
    ],
    claims: [
      {
        id: 'claim-1',
        statementJa: '合成の記述',
        nature: 'observation',
        verification: 'confirmed',
        measurements: [
          {
            evidenceId: 'museum',
            quantity: {
              value: 12.5,
              unit: 'pc',
              uncertainty: null,
              method: null,
              referenceFrame: null,
            },
          },
        ],
        evidenceIds: ['museum'],
      },
    ],
    media: [
      {
        id: 'media-1',
        kind: 'photo',
        sourceId: 'museum',
        sourceUrl: url,
        originalUrl: url + '/image',
        thumbnailUrl: url + '/thumb',
        owner: '合成機関',
        credit: '合成撮影者',
        width: 100,
        height: 100,
        capturedOn: null,
        instrument: null,
        rights: [{ ...right }],
      },
    ],
    textRights: [{ ...right }],
    tags: ['合成'],
    detail: details.news,
  };
}
const policy: CurrentPolicy = {
  currentRevision: 1,
  sourceVersions: new Map([['museum', 'a']]),
  now,
};
const decode = (input: unknown) =>
  decodeAstronomyContent(JSON.stringify(input));
const edit = (tweak: (article: ReturnType<typeof fixture>) => void) => {
  const article = fixture();
  tweak(article);
  return article;
};

describe('astronomy JSON contract', () => {
  it.each(contentKinds)(
    'validates the %s payload and preserves unknowns',
    (kind) => {
      const source = { ...fixture(), kind, detail: details[kind] };
      expect(decode(source)).toEqual({ ok: true, content: source });
    },
  );
  it.each([
    ['future schema', { version: 2 }],
    ['unexpected fields', { internalToken: 'synthetic-value' }],
    [
      'unsafe evidence',
      {
        sources: [
          { ...fixture().sources[0], originalUrl: 'javascript:alert(1)' },
        ],
      },
    ],
    [
      'loopback link',
      {
        sources: [
          { ...fixture().sources[0], originalUrl: 'https://127.0.0.1/' },
        ],
      },
    ],
    [
      'credential-bearing link',
      {
        sources: [
          {
            ...fixture().sources[0],
            originalUrl: 'https://user:password@public.example.org/',
          },
        ],
      },
    ],
    ['invalid date', { publishedAt: '2026-02-30T00:00:00.000Z' }],
    ['markup summary', { summaryJa: '<b>test</b>' }],
    ['directional controls', { summaryJa: 'test\u202Etext' }],
    ['unknown kind', { kind: 'constructor' }],
    ['category payload mismatch', { kind: 'equipment' }],
  ])('rejects %s', (_, patch) =>
    expect(decode({ ...fixture(), ...patch })).toEqual({
      ok: false,
      reason: 'shape',
    }),
  );
  it('bounds UTF-8 bytes and reports malformed or non-string data', () => {
    expect(decodeAstronomyContent('星'.repeat(40_000))).toEqual({
      ok: false,
      reason: 'size',
    });
    expect(decodeAstronomyContent('{')).toEqual({ ok: false, reason: 'json' });
    expect(decodeAstronomyContent(fixture())).toEqual({
      ok: false,
      reason: 'shape',
    });
  });
  it.each([
    [
      'duplicate source',
      edit((x) => {
        x.sources.push(...x.sources);
      }),
    ],
    [
      'missing claim provenance',
      edit((x) => {
        const c = x.claims[0];
        if (c) c.evidenceIds = [];
      }),
    ],
    [
      'orphan image provenance',
      edit((x) => {
        const m = x.media[0];
        if (m) m.sourceId = 'missing';
      }),
    ],
    [
      'duplicate grant',
      edit((x) => {
        x.textRights.push({ ...right, status: 'prohibited' });
      }),
    ],
    [
      'grant without evidence',
      edit((x) => {
        x.textRights = [{ ...right, evidenceUrl: null }];
      }),
    ],
    [
      'invalid revision transition',
      edit((x) => {
        x.revision.previous = 1;
      }),
    ],
    [
      'withdrawal without a withdrawal revision',
      edit((x) => {
        x.review = 'withdrawn';
      }),
    ],
    [
      'unsupported peer review',
      {
        ...fixture(),
        kind: 'research',
        detail: { ...details.research, review: 'peer-reviewed' },
      },
    ],
    [
      'broken featured image',
      {
        ...fixture(),
        kind: 'official-photo',
        detail: { ...details['official-photo'], featuredMediaId: 'missing' },
      },
    ],
    [
      'forecast issued after start',
      {
        ...fixture(),
        kind: 'space-weather',
        detail: { ...details['space-weather'], issuedAt: now },
      },
    ],
    [
      'duplicate month',
      {
        ...fixture(),
        kind: 'seasonal-target',
        detail: { ...details['seasonal-target'], months: [1, 1] },
      },
    ],
  ])('rejects %s', (_, item) =>
    expect(decode(item)).toEqual({ ok: false, reason: 'references' }),
  );
});

describe('publication boundaries', () => {
  it('requires current verification, provenance and claims before search or display', () => {
    const item = fixture();
    expect(publicationDecision(item, 'app', policy).state).toBe('ready');
    expect(searchResult(item, policy)?.id).toBe(item.id);
    expect(searchResult(item, { ...policy, currentRevision: 2 })).toBeNull();
    expect(
      publicationDecision(item, 'app', {
        ...policy,
        sourceVersions: new Map(),
      }),
    ).toEqual({ state: 'source-hold' });
    expect(publicationDecision(item, 'app', { ...policy, now: end })).toEqual({
      state: 'stale',
    });
    const conflicting = edit((x) => {
      const c = x.claims[0];
      if (c) c.verification = 'conflicting';
    });
    expect(publicationDecision(conflicting, 'app', policy)).toEqual({
      state: 'claim-hold',
    });
  });
  it('indexes known catalog designations alongside aliases', () => {
    expect(
      searchResult(
        {
          ...fixture(),
          kind: 'celestial-object',
          detail: details['celestial-object'],
        },
        policy,
      ),
    ).toMatchObject({ identifiers: ['M 99'], aliases: ['合成天体'] });
  });
  it('withholds space weather beyond its own valid window', () => {
    const item = {
      ...fixture(),
      kind: 'space-weather',
      detail: { ...details['space-weather'], window: { start, end: now } },
    } as const;
    expect(publicationDecision(item, 'app', policy)).toEqual({
      state: 'stale',
    });
  });
  it('evaluates link and commercial rights separately and denies expired grants', () => {
    const item = edit((x) => {
      x.textRights.push(
        { ...right, channel: 'ad-app' },
        { ...right, channel: 'source-link', action: 'link' },
      );
    });
    expect(publicationDecision(item, 'ad-app', policy)).toEqual({
      state: 'rights',
    });
    expect(sourceLink(item, policy)).toEqual({ url, credits: ['合成資料'] });
    item.textRights.push({
      ...right,
      channel: 'ad-app',
      action: 'commercial',
      expiresAt: now,
    });
    expect(publicationDecision(item, 'ad-app', policy)).toEqual({
      state: 'rights',
    });
  });
  it('requires separate translation rights to disclose translated text', () => {
    const item = fixture();
    item.textOrigin = 'translated';
    expect(publicationDecision(item, 'app', policy)).toEqual({
      state: 'rights',
    });
    item.textRights.push({ ...right, action: 'translate' });
    expect(publicationDecision(item, 'app', policy).state).toBe('ready');
  });
  it('projects public data without policy fields or unapproved original URLs', () => {
    const item = fixture();
    const projected = publicContent(item, 'app', policy);
    expect(projected).toMatchObject({
      id: item.id,
      revision: 1,
      primarySourceUrl: null,
      citations: [{ id: 'museum', documentVersion: 'w1' }],
      media: [{ id: 'media-1', presentation: { type: 'hidden' } }],
    });
    expect(JSON.stringify(projected)).not.toContain(url);
    expect(projected).not.toHaveProperty('textRights');
    expect(projected?.citations[0]).not.toHaveProperty('policyVersion');
    expect(publicContent(item, 'ad-app', policy)).toBeNull();
  });
  it('requires image credit, scoped image permissions and a distinct thumbnail modification grant', () => {
    const item = fixture();
    expect(mediaDisclosure(item, 'media-1', 'app', policy, 'original')).toEqual(
      {
        type: 'image',
        url: url + '/image',
        credits: ['合成撮影者', '合成資料'],
      },
    );
    expect(
      mediaDisclosure(item, 'media-1', 'app', policy, 'thumbnail'),
    ).toEqual({ type: 'hidden' });
    const m = item.media[0];
    m?.rights.push({ ...right, channel: 'source-link', action: 'link' });
    expect(
      mediaDisclosure(item, 'media-1', 'app', policy, 'thumbnail'),
    ).toMatchObject({ type: 'link', url });
    m?.rights.push({ ...right, action: 'modify' });
    expect(
      mediaDisclosure(item, 'media-1', 'app', policy, 'thumbnail'),
    ).toMatchObject({ type: 'image', url: url + '/thumb' });
    if (m) m.credit = null;
    expect(
      mediaDisclosure(item, 'media-1', 'app', policy, 'original'),
    ).toMatchObject({ type: 'link', url });
    expect(mediaDisclosure(item, 'media-1', 'x', policy, 'original')).toEqual({
      type: 'hidden',
    });
  });
  it('binds notification intents to recipient, consent, purpose and current revision', () => {
    const item = edit((x) => {
      x.textRights.push({ ...right, channel: 'telegram' });
    });
    const recipient = {
      id: 'subscriber-1',
      enabled: true,
      previouslyDeliveredRevision: null,
    };
    expect(notificationIntent(item, policy, recipient)?.deliveryKey).toBe(
      'synthetic-article:1:telegram:publication:subscriber-1',
    );
    expect(
      notificationIntent(item, policy, { ...recipient, enabled: false }),
    ).toBeNull();
    expect(
      notificationIntent(item, policy, {
        ...recipient,
        previouslyDeliveredRevision: 1,
      }),
    ).toBeNull();
    item.revision = {
      ...item.revision,
      number: 2,
      previous: 1,
      change: 'correction',
      reasonJa: '合成訂正',
    };
    expect(
      notificationIntent(
        item,
        { ...policy, currentRevision: 2 },
        { ...recipient, previouslyDeliveredRevision: 1 },
      )?.purpose,
    ).toBe('correction');
    item.revision.change = 'withdrawal';
    item.review = 'withdrawn';
    const current = { ...policy, currentRevision: 2 };
    expect(searchResult(item, current)).toBeNull();
    expect(
      mediaDisclosure(item, 'media-1', 'app', current, 'original'),
    ).toEqual({ type: 'hidden' });
    expect(notificationIntent(item, current, recipient)).toBeNull();
    expect(
      notificationIntent(item, current, {
        ...recipient,
        previouslyDeliveredRevision: 1,
      }),
    ).toMatchObject({
      purpose: 'withdrawal',
      deliveryKey: 'synthetic-article:2:telegram:withdrawal:subscriber-1',
    });
  });
});
