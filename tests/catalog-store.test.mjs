import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { astronomyRead } from '../src/astronomy/catalog/api';
import { catalogFixtureSchema } from '../src/astronomy/catalog/schema';
import {
  automaticHolds,
  emptyInput,
  objectClasses,
  scaleQuantity,
} from '../src/astronomy/catalog/science';
import { AstronomyCatalog } from '../src/astronomy/catalog/store';
import { contentKinds } from '../src/astronomy/contracts';
import {
  ScienceQuarantine,
  scienceFixtureSchema,
} from '../src/astronomy/ingestion/quarantine';
import { syntheticReferenceProfile } from '../src/astronomy/ingestion/sources';
import { sealCapture } from '../src/unattended/envelope';
import {
  fixtureSchema,
  IsolatedCollectionStore,
} from '../src/unattended/store';

const start = '2026-12-06T00:00:00.000Z';
const published = '2026-12-05T00:00:00.000Z';
const until = '2026-12-07T00:00:00.000Z';
const far = '2026-12-10T00:00:00.000Z';
const root = 'https://fixture.example.org/science';
const first = { revision: 0, epoch: 0 },
  pending = { revision: 1, epoch: 1 },
  visible = { revision: 1, epoch: 2 };
const source = {
  id: 'archive',
  version: 'terms-v1',
  validUntil: far,
  classes: [
    'observatory-data',
    'preprint',
    'institutional-release',
    'peer-reviewed-paper',
    'news-report',
    'manufacturer-document',
  ],
};
const details = {
  news: { occurredOn: '2026-11-20' },
  research: {
    identifiers: { doi: null, arxiv: '2612.00001v2' },
    review: 'preprint',
    publishedVersion: 'v2',
  },
  'official-photo': {
    featuredMediaId: 'photo',
    captionJa: '合成画像',
    objectIds: [],
  },
  'celestial-object': {
    identifiers: [{ catalog: 'M', designation: '31' }],
    aliases: ['合成銀河'],
    classification: 'galaxy',
    constellation: 'Andromeda',
    distanceClaimId: 'measure',
    sizeClaimId: null,
  },
  fact: { topic: '合成用語', limitationsJa: null },
  history: {
    date: { precision: 'month', value: '1900-12' },
    calendar: 'gregorian',
    historicalLabelJa: '原資料',
  },
  mission: {
    missionId: 'mission-test',
    milestone: 'delayed',
    launchWindow: null,
  },
  phenomenon: {
    window: { start, end: until },
    visibilityJa: null,
    region: '日本',
  },
  'space-weather': {
    productId: 'weather-test',
    mode: 'forecast',
    issuedAt: start,
    window: { start, end: until },
    metricClaimIds: ['measure'],
  },
  'observing-guide': {
    topic: '合成観測入門',
    level: 'beginner',
    conditionsJa: null,
  },
  'seasonal-target': {
    objectIds: ['target-object'],
    months: [1, 12],
    region: '日本',
    conditionsJa: null,
  },
  equipment: {
    manufacturer: '合成メーカー',
    model: 'TEST-01',
    specificationClaimIds: ['measure'],
  },
};
const right = (channel = 'app', action = 'republish', extra = {}) => ({
  channel,
  action,
  status: 'permitted',
  evidenceUrl: root + '/rights',
  checkedAt: start,
  expiresAt: until,
  credit: '合成のクレジット',
  ...extra,
});
const measure = (value = 12, unit = 'pc', uncertainty = 0.3) => ({
  evidenceId: 'archive',
  quantity: {
    value,
    unit,
    uncertainty,
    method: 'fixture',
    referenceFrame: null,
  },
});
function doc(kind = 'news', id = kind) {
  return {
    version: 1,
    kind,
    id,
    locale: 'ja-JP',
    titleJa: '合成 ' + kind,
    summaryJa: '合成データの要旨です。',
    textOrigin: 'original-editorial',
    review: 'draft',
    verification: null,
    publishedAt: published,
    revision: {
      number: 1,
      previous: null,
      change: 'initial',
      reasonJa: null,
      evidenceIds: ['archive'],
      updatedAt: start,
    },
    primarySourceId: 'archive',
    sources: [
      {
        id: 'archive',
        policyVersion: source.version,
        documentVersion: 'doc-v1',
        sourceClass: kind === 'research' ? 'preprint' : 'observatory-data',
        originalUrl: root + '/doc',
        publisher: '合成機関',
        locator: 'INTERNAL_CAPTURE_LOCATOR',
        checkedAt: start,
      },
    ],
    claims: [
      {
        id: 'measure',
        statementJa: '合成測定です。',
        nature: 'observation',
        verification: 'unknown',
        evidenceIds: ['archive'],
        measurements: [measure()],
      },
    ],
    media:
      kind === 'official-photo'
        ? [
            {
              id: 'photo',
              kind: 'photo',
              sourceId: 'archive',
              sourceUrl: root + '/doc',
              originalUrl: root + '/original',
              thumbnailUrl: root + '/thumb',
              owner: '合成機関',
              credit: '合成撮影者',
              width: 100,
              height: 200,
              capturedOn: '2026-11-20',
              instrument: '試験望遠鏡',
              rights: [right(), right('source-link', 'link')],
            },
          ]
        : [],
    textRights: [right(), right('source-link', 'link')],
    tags: ['合成試験'],
    detail: structuredClone(details[kind]),
  };
}
function check(item, target = 'document', interpretation = 'supports') {
  return {
    target,
    sourceId: item.primarySourceId,
    document: item.sources[0].documentVersion,
    excerpt: 'PRIVATE_SOURCE_EXCERPT',
    interpretation,
  };
}
const checks = (item) => [
  check(item),
  ...item.claims.map((c) => check(item, c.id)),
];
const photoInput = {
  ...emptyInput,
  explanationJa: '合成画像の解説',
  photoDetails: [
    {
      id: 'photo',
      observatory: '合成観測所',
      thumbnailRights: [right(), right('app', 'modify')],
    },
  ],
};
const later = (item, change = 'correction') => ({
  ...item,
  titleJa: item.titleJa + ' 更新',
  revision: {
    ...item.revision,
    number: 2,
    previous: 1,
    change,
    reasonJa: '公式合成資料に訂正がありました',
    updatedAt: new Date(now).toISOString(),
  },
});
let mf, db, now, observation;
const make = () =>
  new AstronomyCatalog(
    db,
    () =>
      observation === null
        ? null
        : {
            checkedAt: new Date(now).toISOString(),
            plan: 'free',
            provenance: 'fixture',
            cronTriggers: 0,
            cpuP99Ms: 2,
            projectDatabaseBytes: 0,
            telemetry: 0,
            telemetryUnit: 'bytes',
            requests: 0,
            reads: 0,
            writes: 0,
            databaseBytes: 0,
            ...observation,
          },
    () => now,
  );
const append = (item, input = emptyInput, expecting = first) =>
  make().append(JSON.stringify(item), input, expecting);
const compare = (item, expecting = pending) =>
  make().compareEvidence(item.id, expecting, 'reviewer', checks(item));
const approve = (item, expecting = pending, activeUntil = until) =>
  make().approve(item.id, expecting, 'editor', '合成編集承認', activeUntil);
async function publish(item, input = emptyInput) {
  expect(await append(item, input)).toMatchObject({ state: 'saved' });
  expect(await compare(item)).toMatchObject({ state: 'compared' });
  expect(await approve(item)).toMatchObject({ state: 'visible' });
}
const get = async (path, init) =>
  astronomyRead(
    new Request('https://fixture.example.org' + path, init),
    make(),
  );
async function body(path) {
  const res = await get(path);
  expect(res.status).toBe(200);
  return res.json();
}

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("fixture")}}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['CATALOG'],
    }),
  );
  db = await mf.getD1Database('CATALOG');
  for (const sql of [
    ...fixtureSchema,
    ...scienceFixtureSchema,
    ...catalogFixtureSchema,
  ])
    await db.prepare(sql).run();
});
beforeEach(async () => {
  now = Date.parse(start);
  observation = {};
  const wipe = [
    'r04_action',
    'r04_search',
    'r04_identifier',
    'r04_relation',
    'r04_reference',
    'r04_revision',
    'r04_head',
    'r04_source',
    'r04_usage',
    'r03_item',
    'r03_page',
    'r03_attempt',
    'r03_state',
    'r02_inbox',
    'r02_grants',
  ];
  await db.batch(wipe.map((t) => db.prepare('DELETE FROM ' + t)));
  expect(await make().allowSource(source)).toBe(true);
});
afterAll(async () => {
  await mf?.dispose();
});

describe('science catalog in isolated workerd D1', () => {
  it.each(contentKinds)(
    'stores and restores %s and retains domain-specific detail',
    async (kind) => {
      const item = doc(kind);
      if (kind === 'seasonal-target')
        expect(
          await append(doc('celestial-object', 'target-object')),
        ).toMatchObject({ state: 'saved' });
      await publish(item, kind === 'official-photo' ? photoInput : emptyInput);
      const response = await body('/v1/content/' + item.id);
      expect(response).toMatchObject({
        fixture: true,
        kind,
        detail: item.detail,
        publishedAt: published,
        verifiedAt: start,
      });
      const json = JSON.stringify(response);
      expect(json).not.toContain('INTERNAL_CAPTURE_LOCATOR');
      expect(json).not.toContain('PRIVATE_SOURCE_EXCERPT');
      expect(json).not.toContain('terms-v1');
      const rows = await db.prepare('PRAGMA foreign_key_check').all();
      expect(rows.results).toEqual([]);
    },
  );

  it('requires evidence comparison and a distinct editor before anything becomes visible', async () => {
    const item = doc();
    expect(await append(item)).toMatchObject({ state: 'saved' });
    expect(await approve(item)).toMatchObject({ code: 'editorial-hold' });
    expect((await get('/v1/content/news')).status).toBe(404);
    expect(await compare(item)).toMatchObject({ state: 'compared' });
    expect(
      await make().approve(item.id, pending, 'reviewer', '合成内容', until),
    ).toMatchObject({ code: 'editorial-hold' });
    expect(await approve(item)).toMatchObject({ state: 'visible' });
  });
  it('blocks forged publication fields and broken references', async () => {
    const item = doc();
    expect(
      await append({
        ...item,
        review: 'verified',
        verification: {
          checkedAt: start,
          validUntil: until,
          ruleVersion: 'fake',
        },
      }),
    ).toMatchObject({ state: 'held' });
    item.claims[0].evidenceIds = ['absent'];
    expect(await append(item)).toMatchObject({ state: 'held' });
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r04_revision').first('n'),
    ).toBe(0);
  });
  it('does not grant scientific authority to news and requires the pinned document and locator', async () => {
    const item = doc();
    item.sources[0].sourceClass = 'news-report';
    expect(await append(item)).toMatchObject({ state: 'saved' });
    expect(await compare(item)).toMatchObject({ code: 'scientific-hold' });
    expect(
      await make().compareEvidence(item.id, pending, 'reviewer', [
        { ...check(item), document: 'wrong' },
      ]),
    ).toMatchObject({ state: 'held' });
  });
  it('blocks conflicting measurements while preserving original facts and both values', async () => {
    const item = doc();
    item.claims[0].measurements.push(measure(55, 'pc'));
    expect(await append(item)).toMatchObject({ state: 'saved' });
    expect(automaticHolds(item, emptyInput)).toContain(
      'measurement-conflict:measure',
    );
    expect(await compare(item)).toMatchObject({ state: 'held' });
    const row = await db.prepare('SELECT body FROM r04_revision').first('body');
    expect(JSON.parse(row).claims[0].measurements).toHaveLength(2);
    expect((await get('/v1/content/news')).status).toBe(404);
  });
  it.each(['unsupported', 'km', 'Kp'])(
    'validates units and range for %s',
    async (unit) => {
      const item = doc('celestial-object');
      item.claims[0].measurements = [measure(unit === 'Kp' ? 10 : 3, unit)];
      const outcome = automaticHolds(item, emptyInput);
      expect(outcome.length === 0).toBe(unit === 'km');
    },
  );
  it('retains method and scale context without inventing uncertainty', () => {
    expect(scaleQuantity(measure(3, 'km', null).quantity)).toEqual({
      value: 3000,
      error: null,
      dimension: 'length',
      factor: 1000,
      rule: 'scale-v1',
    });
  });

  it('distinguishes aliases from stable identifiers and returns ambiguous candidates', async () => {
    const a = doc('celestial-object', 'object-a'),
      b = doc('celestial-object', 'object-b');
    b.detail.identifiers = [{ catalog: 'NGC', designation: '224' }];
    await publish(a);
    await publish(b);
    expect(
      (
        await body(
          '/v1/search?scope=information&q=' + encodeURIComponent('合成銀河'),
        )
      ).items,
    ).toHaveLength(2);
    expect(
      (await body('/v1/search?q=Messier%20031')).items.map((x) => x.id),
    ).toEqual(['object-a']);
    expect(
      (await body('/v1/search?q=NGC%20224')).items.map((x) => x.id),
    ).toEqual(['object-b']);
    const attempt = doc('celestial-object', 'object-c');
    attempt.detail.identifiers = [{ catalog: 'M', designation: '０３１' }];
    expect(await append(attempt)).toMatchObject({
      code: 'authority-or-conflict',
    });
  });
  it('supports the ten astronomical classes without guessing an unknown class', () => {
    for (const classification of objectClasses) {
      const item = doc('celestial-object');
      item.detail.classification = classification;
      expect(automaticHolds(item, emptyInput)).not.toContain('classification');
    }
    const item = doc('celestial-object');
    item.detail.classification = 'made-up';
    expect(automaticHolds(item, emptyInput)).toContain('classification');
  });
  it('checks object references and exposes only authorized, current related records', async () => {
    const item = doc('official-photo', 'related-photo');
    item.detail.objectIds = ['target-object'];
    expect(await append(item, photoInput)).toMatchObject({ state: 'held' });
    await publish(doc('celestial-object', 'target-object'));
    await publish(item, photoInput);
    expect(
      (await body('/v1/objects/target-object/related')).items.map((x) => x.id),
    ).toEqual(['related-photo']);
  });

  it('evaluates app, ad, Telegram, X, links, and thumbnail transformations independently', async () => {
    const item = doc('official-photo');
    item.textRights.push(right('ad-app'), right('telegram'));
    const extra = {
      ...photoInput,
      photoDetails: [
        { ...photoInput.photoDetails[0], thumbnailRights: [right()] },
      ],
    };
    await publish(item, extra);
    const p = await make().detail(item.id);
    expect(p.media[0].original).toMatchObject({
      type: 'image',
      url: root + '/original',
    });
    expect(p.media[0].presentation).toMatchObject({
      type: 'link',
      url: root + '/doc',
    });
    expect(await make().detail(item.id, 'ad-app')).toBeNull();
    expect(await make().delivery(item.id, 'x')).toBeNull();
    expect((await make().delivery(item.id, 'telegram')).media).toEqual([
      {
        type: 'link',
        url: root + '/doc',
        credits: ['合成撮影者', '合成のクレジット'],
      },
    ]);
    expect(
      (await get('/v1/content/official-photo')).headers.get('cache-control'),
    ).toContain('no-store');
  });
  it('holds unknown photo and translation rights', async () => {
    const item = doc('official-photo');
    item.textOrigin = 'translated';
    item.media[0].rights = [];
    expect(await append(item)).toMatchObject({ state: 'saved' });
    expect(await compare(item)).toMatchObject({ state: 'compared' });
    expect(await approve(item)).toMatchObject({ code: 'publication-held' });
    expect((await body('/v1/content')).items).toEqual([]);
  });
  it('expires display separately from verification and returns no unsafe byte URLs', async () => {
    const item = doc('official-photo');
    item.media[0].rights = [
      right('app', 'republish', { expiresAt: '2026-12-06T00:00:10.000Z' }),
    ];
    await publish(item, photoInput);
    expect((await make().detail(item.id)).media[0].original.type).toBe('image');
    now += 20_000;
    const dto = await make().detail(item.id);
    expect(dto.media[0].original).toEqual({ type: 'hidden' });
    expect(dto.media[0].presentation.url).toBe(root + '/thumb');
  });
  it('never lets a superseded revision or stale index match after a correction', async () => {
    const item = doc();
    await publish(item);
    const next = later(item);
    next.tags = ['訂正'];
    expect(await append(next, emptyInput, visible)).toMatchObject({
      state: 'saved',
      revision: 2,
    });
    expect(
      (await body('/v1/search?q=' + encodeURIComponent('合成試験'))).items,
    ).toEqual([]);
    expect((await get('/v1/content/news')).status).toBe(404);
    const two = { revision: 2, epoch: 3 };
    expect(await compare(next, two)).toMatchObject({ state: 'compared' });
    expect(await approve(next, two)).toMatchObject({ state: 'visible' });
    expect(await body('/v1/content/news')).toMatchObject({
      corrected: true,
      revision: 2,
    });
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r04_revision').first('n'),
    ).toBe(2);
  });
  it('retains a withdrawal marker without exposing the paper; prevents resurrection and version rollback', async () => {
    const item = doc('research');
    await publish(item);
    const older = later(item);
    older.detail = {
      ...item.detail,
      identifiers: { doi: null, arxiv: '2612.00001v1' },
      publishedVersion: 'v1',
    };
    expect(await append(older, emptyInput, visible)).toMatchObject({
      code: 'older-paper-version',
    });
    expect(
      await make().hold(
        item.id,
        visible,
        'editor',
        '公式合成撤回',
        check(item, 'document', 'contradicts'),
        'withdrawal',
      ),
    ).toMatchObject({ state: 'withdrawal' });
    const res = await get('/v1/content/research');
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({
      id: item.id,
      revision: 1,
      state: 'withdrawn',
      fixture: true,
    });
    expect(
      await append(later(item), emptyInput, { revision: 1, epoch: 3 }),
    ).toMatchObject({ state: 'held' });
  });
  it('hides current results after source revocation and preserves source version retirement', async () => {
    const item = doc();
    await publish(item);
    expect(await make().revokeSource('archive', 'terms-v1')).toBe(true);
    expect(await make().allowSource(source)).toBe(false);
    expect((await body('/v1/content')).items).toEqual([]);
    expect((await get('/v1/content/news')).status).toBe(410);
  });
  it('atomically handles competing append and editorial actions', async () => {
    const item = doc();
    const a = await Promise.all([
      append(item),
      append({ ...item, titleJa: '別の合成原稿' }),
    ]);
    expect(a.filter((x) => x.state === 'saved')).toHaveLength(1);
    expect(await compare(item)).toMatchObject({ state: 'compared' });
    const b = await Promise.all([approve(item), approve(item)]);
    expect(b.filter((x) => x.state === 'visible')).toHaveLength(1);
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r04_revision').first('n'),
    ).toBe(1);
  });
  it('rolls back an interrupted index write and resumes with the same expected head', async () => {
    await db
      .prepare(
        "CREATE TRIGGER fixture_index_failure BEFORE INSERT ON r04_search BEGIN SELECT RAISE(ABORT,'fixture'); END",
      )
      .run();
    try {
      await expect(append(doc())).rejects.toThrow();
      expect(
        await db.prepare('SELECT COUNT(*) AS n FROM r04_head').first('n'),
      ).toBe(0);
      expect(
        await db.prepare('SELECT COUNT(*) AS n FROM r04_revision').first('n'),
      ).toBe(0);
    } finally {
      await db.prepare('DROP TRIGGER fixture_index_failure').run();
    }
    expect(await append(doc())).toMatchObject({ state: 'saved' });
  });

  it('joins a signed receipt, current R03 quarantine row and the R04 draft', async () => {
    const sourceId = 'r03-fixture',
      approval = 'b'.repeat(64),
      at = Date.parse(start),
      expiry = at + 3_600_000;
    expect(
      await make().allowSource({
        id: sourceId,
        version: approval,
        validUntil: new Date(expiry).toISOString(),
        classes: ['editorial'],
      }),
    ).toBe(true);
    await db
      .prepare(
        'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
      )
      .bind(
        sourceId,
        'astronomy',
        approval,
        expiry,
        'https://fixture.example.org',
        '["/science"]',
        'news',
      )
      .run();
    const key = await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ]);
    const capture = {
      id: 'r03-capture',
      lane: 'astronomy',
      kind: 'news',
      sourceId,
      approval,
      fetchedAt: at,
      url: root,
      contentType: 'application/json',
      content: JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            key: 'fixture',
            url: root + '/paper',
            title: '合成資料',
            published: '2026-12-05T00:00:00Z',
            detail: { occurredOn: null },
          },
        ],
      }),
    };
    const wire = await sealCapture(capture, 'fixture-key', key.privateKey, at);
    const intake = new IsolatedCollectionStore(db);
    const keys = new Map([
      [
        'fixture-key',
        {
          key: key.publicKey,
          lane: 'astronomy',
          notBefore: at - 1000,
          notAfter: expiry,
        },
      ],
    ]);
    expect(await intake.receive(wire, keys, at)).toBe('accepted');
    const q = new ScienceQuarantine(db, () => now);
    const metrics = {
      plan: 'free',
      provenance: 'fixture',
      checkedAt: start,
      cronTriggers: 0,
      cpuP99Ms: 2,
      projectDatabaseBytes: 0,
      telemetry: 0,
      telemetryUnit: 'bytes',
      requests: 0,
      reads: 0,
      writes: 0,
      databaseBytes: 0,
    };
    expect(
      await q.consume(
        capture.id,
        {
          sourceId,
          kind: 'news',
          initialUrl: root,
          profile: syntheticReferenceProfile,
        },
        metrics,
        AbortSignal.timeout(5000),
      ),
    ).toMatchObject({ state: 'quarantined' });
    const id = await db.prepare('SELECT id FROM r03_item').first('id');
    const copy = {
      titleJa: '合成原稿',
      summaryJa: '合成資料の要旨です。',
      textOrigin: 'original-editorial',
    };
    expect(await make().ingest(id, copy, first)).toMatchObject({
      state: 'saved',
    });
    expect(await make().ingest(id, copy, pending)).toMatchObject({
      state: 'unchanged',
    });
    const raw = await db
      .prepare('SELECT body FROM r04_revision WHERE id=?')
      .bind(id)
      .first('body');
    const item = JSON.parse(raw);
    expect(await compare(item)).toMatchObject({ state: 'compared' });
    expect(
      await approve(item, pending, new Date(expiry).toISOString()),
    ).toMatchObject({ code: 'publication-held' });
    const edited = later(item, 'update');
    edited.textRights = [
      right('app', 'republish', { expiresAt: new Date(expiry).toISOString() }),
    ];
    expect(await append(edited, emptyInput, pending)).toMatchObject({
      state: 'saved',
      revision: 2,
    });
    const two = { revision: 2, epoch: 2 };
    expect(await compare(edited, two)).toMatchObject({ state: 'compared' });
    expect(
      await approve(edited, two, new Date(expiry).toISOString()),
    ).toMatchObject({ state: 'visible' });
    expect((await get('/v1/content/' + id)).status).toBe(200);
    await db
      .prepare('UPDATE r02_grants SET revoked=1 WHERE source_id=?')
      .bind(sourceId)
      .run();
    expect((await get('/v1/content/' + id)).status).toBe(404);
  });
  it('holds a malformed filter and keeps search pagination bounded', async () => {
    await publish(doc('news', 'a'));
    await publish(doc('news', 'b'));
    const page = await body(
      '/v1/content?kind=news&source=archive&verification=verified&limit=1',
    );
    expect(page.items[0].id).toBe('a');
    expect(
      (
        await body(
          '/v1/content?kind=news&source=archive&limit=1&cursor=' +
            encodeURIComponent(page.next),
        )
      ).items[0].id,
    ).toBe('b');
    for (const path of [
      '/v1/content?limit=900',
      '/v1/content?sort=DROP',
      '/v1/content?kind=news&kind=fact',
      '/v1/content?cursor=invalid',
      '/v1/search?q=%3Ctag%3E',
      '/v1/content?source=' + encodeURIComponent("archive' OR '1'='1"),
    ]) {
      expect((await get(path)).status).toBe(400);
    }
    expect((await get('/v1/content', { method: 'POST' })).status).toBe(405);
  });
  it('holds writes and reads when the independent Free reservation is exhausted', async () => {
    observation = null;
    expect(await append(doc())).toMatchObject({ state: 'held' });
    expect((await get('/v1/content')).status).toBe(503);
    expect((await get('/v1/content/fixture')).status).toBe(503);
    observation = { requests: 99_980 };
    expect(await append(doc())).toMatchObject({ state: 'held' });
    observation = {};
    await db.prepare('UPDATE r04_usage SET reads=160').run();
    expect((await get('/v1/content')).status).toBe(503);
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r02_inbox').first('n'),
    ).toBe(0);
  });

  it('keeps a private revision diff and measurement rules while public responses conceal the archive', async () => {
    const item = doc();
    await publish(item);
    expect(await append(later(item), emptyInput, visible)).toMatchObject({
      state: 'saved',
    });
    const [latest, original] = await make().history(item.id);
    expect(latest.changed).toContain('titleJa');
    expect(
      original.actions.find((x) => x.action === 'evidence').evidence
        .measurements[0],
    ).toMatchObject({
      claimId: 'measure',
      quantity: { unit: 'pc', uncertainty: 0.3 },
      conversion: { rule: 'scale-v1', dimension: 'length' },
    });
    expect((await get('/v1/history/news')).status).toBe(404);
  });
  it('recognizes preview hints without allowing them to override media holds', async () => {
    const item = doc('official-photo');
    await publish(item, photoInput);
    expect(
      await make().hold(
        item.id,
        visible,
        'editor',
        '合成権利の撤回',
        check(item),
        'rights-hold',
      ),
    ).toMatchObject({ state: 'rights-hold' });
    const res = await get('/v1/content/official-photo?state=restricted');
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ state: 'restricted' });
    expect(
      await append(later(item), photoInput, { revision: 1, epoch: 3 }),
    ).toMatchObject({ code: 'rights-refresh-required' });
    expect((await body('/v1/content?kind=official-photo')).items).toEqual([]);
  });
  it('checks source approval again in the same write transaction as editorial publication', async () => {
    const item = doc();
    await append(item);
    await compare(item);
    const racingDb = {
      prepare: db.prepare.bind(db),
      async batch(stmts) {
        await db
          .prepare("UPDATE r04_source SET enabled=0 WHERE id='archive'")
          .run();
        return db.batch(stmts);
      },
    };
    const clock = () => now,
      evidence = () => ({
        checkedAt: start,
        plan: 'free',
        provenance: 'fixture',
        cronTriggers: 0,
        cpuP99Ms: 2,
        projectDatabaseBytes: 0,
        telemetry: 0,
        telemetryUnit: 'bytes',
        requests: 0,
        reads: 0,
        writes: 0,
        databaseBytes: 0,
      });
    const racing = new AstronomyCatalog(racingDb, evidence, clock);
    expect(
      await racing.approve(item.id, pending, 'editor', '合成編集承認', until),
    ).toMatchObject({ state: 'held' });
    expect(
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM r04_action WHERE action='editorial'",
        )
        .first('n'),
    ).toBe(0);
  });
  it('rejects non-fixture identity, credential-bearing evidence URLs and malformed thumbnail permissions', async () => {
    const item = doc('official-photo');
    const extra = {
      ...photoInput,
      photoDetails: [
        { ...photoInput.photoDetails[0], thumbnailRights: [null] },
      ],
    };
    expect(await append(item, extra)).toMatchObject({ code: 'draft-shape' });
    item.sources[0].originalUrl += '?token=fixture-only';
    expect(await append(item, photoInput)).toMatchObject({
      code: 'draft-shape',
    });
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r04_revision').first('n'),
    ).toBe(0);
    await db.prepare('DELETE FROM r04_identity').run();
    try {
      expect((await get('/v1/content')).status).toBe(503);
    } finally {
      await db.prepare(catalogFixtureSchema[1]).run();
    }
  });
  it('returns a withdrawal recheck intent without restoring text or an external destination', async () => {
    const item = doc('research');
    await publish(item);
    await make().hold(
      item.id,
      visible,
      'editor',
      '資料の合成撤回',
      check(item, 'document', 'contradicts'),
      'withdrawal',
    );
    expect(await make().delivery(item.id, 'x')).toEqual({
      fixture: true,
      id: item.id,
      revision: 1,
      channel: 'x',
      purpose: 'review-withdrawal',
    });
  });

  it('uses the current time again before sending projected data', async () => {
    const item = doc();
    item.textRights = [
      right('app', 'republish', { expiresAt: '2026-12-06T00:00:10.000Z' }),
    ];
    await publish(item);
    let calls = 0;
    const racing = new AstronomyCatalog(
      db,
      () => ({
        checkedAt: start,
        plan: 'free',
        provenance: 'fixture',
        cronTriggers: 0,
        cpuP99Ms: 2,
        projectDatabaseBytes: 0,
        telemetry: 0,
        telemetryUnit: 'bytes',
        requests: 0,
        reads: 0,
        writes: 0,
        databaseBytes: 0,
      }),
      () => now + (calls++ === 0 ? 0 : 11_000),
    );
    expect(await racing.detail(item.id)).toBeNull();
  });

  it('omits unauthorized optional media details and uses indexed catalog keys', async () => {
    const item = doc();
    const asset = doc('official-photo').media[0];
    item.media = [{ ...asset, rights: [] }];
    await publish(item, {
      ...emptyInput,
      photoDetails: [
        { id: 'photo', observatory: '合成観測所', thumbnailRights: [] },
      ],
    });
    const payload = await body('/v1/content/news');
    expect(payload.media[0]).toMatchObject({
      metadata: null,
      original: { type: 'hidden' },
      presentation: { type: 'hidden' },
    });
    const plan = await db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT id FROM r04_search WHERE term=? ORDER BY published DESC,id LIMIT ?',
      )
      .bind('合成試験', 12)
      .all();
    expect(plan.results[0].detail).toContain('r04_search_time');
  });
});
