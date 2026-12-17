import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterEach, expect, it } from 'vitest';
import { grant } from '../app/r07-local/fixtures';
import {
  observation,
  openFixture,
  sample,
  seedOne,
  seedTime,
} from '../app/r07-local/runtime';
import { catalogFixtureSchema } from '../src/astronomy/catalog/schema';
import { emptyInput } from '../src/astronomy/catalog/science';
import { AstronomyCatalog } from '../src/astronomy/catalog/store';
import { contentKinds } from '../src/astronomy/contracts';
import {
  ScienceQuarantine,
  scienceFixtureSchema,
} from '../src/astronomy/ingestion/quarantine';
import { scienceSourceCandidates } from '../src/astronomy/ingestion/sources';
import { digest } from '../src/collection/text';
import { workshop } from '../src/editorial/api';
import { planX } from '../src/editorial/compose';
import {
  deliveryWindow,
  readMemberPreferences,
  readPreferences,
} from '../src/editorial/preferences';
import { studioSchema } from '../src/editorial/schema';
import { EditorialStudio } from '../src/editorial/studio';
import {
  FirstArticleTelegram,
  privateTelegramBindingHash,
} from '../src/notifications/live-providers';
import { validateLength } from '../src/posts/length';
import { PostStore } from '../src/posts/store';
import { D1SourceRegistry } from '../src/registry';
import { FirstOperation, firstNasaScope } from '../src/release/first-operation';
import {
  sealCapture,
  stagingScienceAudience,
} from '../src/unattended/envelope';
import {
  approvalFingerprint,
  ScheduledCollector,
} from '../src/unattended/runner';
import {
  fixtureSchema,
  IsolatedCollectionStore,
} from '../src/unattended/store';
import { readFirstNasaRss } from '../src/unattended/trial-transport';
import { VerificationStore } from '../src/verification/store';
import {
  approvalFixture,
  fixtureTransport,
  NOW,
  sourceFixture,
  usage,
} from './collection-fixtures';
import { verificationFixture } from './verification-fixtures';

const running: Miniflare[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((runtime) => runtime.dispose()));
});
async function fixture(all = false) {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['EDITORIAL'],
      host: '127.0.0.1',
      port: 0,
    }),
  );
  running.push(runtime);
  const db = await runtime.getD1Database('EDITORIAL');
  const operator = randomBytes(32).toString('hex');
  const env = await openFixture(db, operator, all);
  return {
    ...env,
    db,
    call: (
      route: string,
      method = 'GET',
      body?: object,
      headers?: HeadersInit,
    ) =>
      env.request(
        new Request('https://editorial.fixture.local/v1/admin/' + route, {
          method,
          headers: headers ?? {
            authorization: 'Bearer ' + operator,
            'content-type': 'application/json',
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        }),
      ),
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const pref = (revision = 1, overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  timeZone: 'Asia/Tokyo',
  revision,
  quietHours: { startLocal: '22:00', endLocal: '07:00' },
  dailyAt: '07:30',
  weeklyAt: '09:00',
  weeklyDay: 1,
  minimumImportance: 0,
  categories: Object.fromEntries(
    contentKinds.map((k) => [
      k,
      k === 'fact'
        ? 'immediate'
        : k === 'equipment'
          ? 'daily'
          : k === 'observing-guide'
            ? 'daily'
            : k === 'history'
              ? 'weekly'
              : 'off',
    ]),
  ),
  ...overrides,
});

async function approve(
  env: Fixture,
  id: string,
  channel: 'x' | 'telegram',
  withdraw = false,
) {
  const draft = (await env.studio.prepare(id, channel, false, withdraw))!;
  expect(draft?.state).toBe('draft');
  expect(
    await env.studio.approve(draft.id, draft.fingerprint, 'test-staff', true),
  ).toBe(true);
  return draft;
}
async function queued(env: Fixture, id = 'r07-fact') {
  const draft = await approve(env, id, 'telegram');
  expect(await env.delivery.schedule('reader-a', draft.id)).not.toBeNull();
  const batch = await env.delivery.assemble('reader-a');
  expect(batch?.parts.map((p) => p.part)).toEqual(['copy', 'management']);
  return { draft, copy: batch!.parts[0]!.id, manage: batch!.parts[1]!.id };
}

async function firstOperation(
  e: Pick<Fixture, 'db' | 'clock'>,
  metered = true,
  sourceApproval?: string,
) {
  await e.db
    .prepare(`CREATE TABLE deployment_identity (
    singleton INTEGER PRIMARY KEY, environment TEXT, database_name TEXT, schema_version INTEGER)`)
    .run();
  await e.db
    .prepare(
      "INSERT INTO deployment_identity VALUES(1,'staging','astro-events-jp-staging',2)",
    )
    .run();
  await e.db.prepare(readFileSync('staging/first-operation.sql', 'utf8')).run();
  const overhead = {
    requests: 1,
    reads: 100,
    writes: 20,
    databaseBytes: 1024,
    telemetry: 8192,
    subrequests: 1,
  };
  return new FirstOperation(
    e.db,
    {
      account: '1514f5aa90cda572796a699965567bee',
      databaseId: '14a756a0-4721-482a-9021-47d237be6f02',
    },
    () =>
      metered ? { ...observation(e.clock()), provenance: 'cloudflare' } : null,
    { migration: overhead, supervision: overhead, cleanup: overhead },
    e.clock,
    sourceApproval,
  );
}

it('admits only the staged signature and reserved NASA receipt through the non-fixture science stores', async () => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['STAGING_SCIENCE'],
      host: '127.0.0.1',
      port: 0,
    }),
  );
  running.push(runtime);
  const db = await runtime.getD1Database('STAGING_SCIENCE');
  await db.batch(
    [
      ...fixtureSchema,
      ...scienceFixtureSchema,
      ...catalogFixtureSchema,
      ...studioSchema,
    ]
      .filter((statement) => !statement.startsWith('INSERT INTO '))
      .map((statement) => db.prepare(statement)),
  );
  const e = { db, clock: () => seedTime };
  const fingerprint = '1'.repeat(64);
  const operation = await firstOperation(e, true, fingerprint);
  const expires = e.clock() + 600_000;
  await e.db.batch([
    e.db
      .prepare(
        'INSERT INTO r10_first_operation(singleton,nasa_until,nasa_profile_b_until) VALUES(1,?,?)',
      )
      .bind(expires, expires),
  ]);
  expect(await operation.startNasa()).toBeNull();
  await e.db
    .prepare(
      'INSERT INTO r02_grants(source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
    )
    .bind(
      'nasa',
      'astronomy',
      fingerprint,
      expires,
      'https://www.nasa.gov',
      '["/news-release/feed/"]',
      'news',
    )
    .run();
  expect(
    (await Promise.all([operation.startNasa(), operation.startNasa()])).sort(),
  ).toEqual([1, null]);
  expect(await operation.reserveNasaRequest(1)).toBe(true);
  expect(await operation.pinNasaRobots('2'.repeat(64))).toBe(true);
  expect(await operation.reserveNasaRequest(2)).toBe(true);
  const id = await operation.receiptId();
  if (!id) throw Error('missing-stage-receipt');
  const at = e.clock();
  const pair = await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ]);
  if (!('publicKey' in pair)) throw Error('missing-key');
  const keys = new Map([
    [
      'staging-key',
      {
        key: pair.publicKey,
        lane: 'astronomy' as const,
        notBefore: at,
        notAfter: expires,
      },
    ],
  ]);
  const capture = {
    ...firstNasaScope,
    id,
    approval: fingerprint,
    fetchedAt: at,
    contentType: 'application/rss+xml',
    content: `<rss version="2.0"><channel><title>Local test</title><item><guid>stage-1</guid><title>Stage article</title><link>https://www.nasa.gov/news-release/stage-1/</link><description>Local verification data.</description><pubDate>${new Date(at - 3600_000).toUTCString()}</pubDate></item></channel></rss>`,
  };
  const store = new IsolatedCollectionStore(e.db, operation);
  const fixtureSignature = await sealCapture(
    capture,
    'staging-key',
    pair.privateKey,
    at,
  );
  expect(await store.receive(fixtureSignature, keys, at)).toBe(
    'invalid-signature',
  );
  const signature = await sealCapture(
    capture,
    'staging-key',
    pair.privateKey,
    at,
    stagingScienceAudience,
  );
  expect(await store.receive(signature, keys, at)).toBe('accepted');
  expect(await store.receive(signature, keys, at)).toBe('duplicate');
  const observe = () => ({
    ...observation(e.clock()),
    provenance: 'cloudflare' as const,
  });
  const nasa = scienceSourceCandidates.find((source) => source.id === 'nasa')!;
  const quarantine = new ScienceQuarantine(e.db, e.clock, operation);
  const target = {
    ...firstNasaScope,
    initialUrl: firstNasaScope.url,
    profile: nasa.profile,
  };
  expect(
    await quarantine.consume(
      id,
      target,
      observe(),
      AbortSignal.timeout(10_000),
    ),
  ).toMatchObject({ state: 'quarantined', changed: 1 });
  const catalog = new AstronomyCatalog(e.db, observe, e.clock, operation);
  const studio = new EditorialStudio(
    e.db,
    catalog,
    observe,
    e.clock,
    undefined,
    operation,
  );
  expect(
    await catalog.allowSource({
      id: 'nasa',
      version: fingerprint,
      validUntil: new Date(expires).toISOString(),
      classes: [nasa.profile.sourceClass],
    }),
  ).toBe(true);
  expect(await studio.budget()).toBe(true);
  const item = await e.db
    .prepare('SELECT id FROM r03_item WHERE source_id=?')
    .bind('nasa')
    .first<string>('id');
  if (!item) throw Error('missing-stage-item');
  expect(
    await catalog.ingest(
      item,
      {
        titleJa: '合成ニュース',
        summaryJa: '隔離環境の検証資料です。',
        textOrigin: 'original-editorial',
      },
      { revision: 0, epoch: 0 },
    ),
  ).toMatchObject({ state: 'saved' });
  await e.db
    .prepare("UPDATE r02_grants SET revoked=1 WHERE source_id='nasa'")
    .run();
  expect(await operation.receiptId()).toBeNull();
  expect(await studio.budget()).toBe(false);
  expect(await operation.reserveNasaRequest(2)).toBe(false);
}, 20_000);

it.each([
  'approved',
  'no-risk-approval',
  'no-metrics',
  'dns-change',
  'redirect',
])(
  'fences the first NASA Profile B cycle (%s)',
  async (mode) => {
    const e = await fixture();
    const operation = await firstOperation(e, mode !== 'no-metrics');
    const expires = e.clock() + 600_000;
    await e.db
      .prepare(
        'INSERT INTO r10_first_operation(singleton,nasa_until,nasa_profile_b_until) VALUES(1,?,?)',
      )
      .bind(expires, mode === 'no-risk-approval' ? null : expires)
      .run();
    const https: string[] = [];
    let dnsCalls = 0;
    const mock = (async (input: Request | URL | string) => {
      if (input instanceof Request) {
        expect(input.method).toBe('GET');
        expect(input.redirect).toBe('manual');
        const path = new URL(input.url);
        expect(path.origin).toBe('https://www.nasa.gov');
        https.push(path.pathname);
        if (path.pathname === '/robots.txt')
          return mode === 'redirect'
            ? Response.redirect('https://www.nasa.gov/robots-old.txt')
            : new Response('User-agent: *\nAllow: /news-release/feed/\n');
        expect(path.pathname).toBe('/news-release/feed/');
        return new Response('<rss/>', {
          headers: { 'Content-Type': 'application/rss+xml' },
        });
      }
      const query = new URL(input);
      expect(query.origin).toBe('https://cloudflare-dns.com');
      expect(query.searchParams.get('name')).toBe('www.nasa.gov');
      const type = Number(query.searchParams.get('type'));
      const question = { name: 'www.nasa.gov.', type };
      dnsCalls++;
      return Response.json(
        {
          Status: 0,
          TC: false,
          Question: [question],
          ...(type === 1
            ? {
                Answer: [
                  {
                    ...question,
                    data:
                      mode === 'dns-change' && dnsCalls > 2
                        ? '1.1.1.2'
                        : '1.1.1.1',
                  },
                ],
              }
            : {}),
        },
        { headers: { 'Content-Type': 'application/dns-json' } },
      );
    }) as typeof fetch;
    const signal = AbortSignal.timeout(15_000);
    const read = readFirstNasaRss(operation, signal, mock);
    if (mode === 'approved') {
      expect(await read).toMatchObject({ text: '<rss/>' });
      await expect(readFirstNasaRss(operation, signal, mock)).rejects.toThrow(
        'policy-changed',
      );
      expect(https).toEqual(['/robots.txt', '/news-release/feed/']);
      expect(dnsCalls).toBe(8);
    } else {
      await expect(read).rejects.toThrow(
        mode === 'dns-change'
          ? 'dns-protection-unavailable'
          : mode === 'redirect'
            ? 'unsafe-redirect'
            : mode === 'no-metrics'
              ? 'FIRST_OPERATION_BUDGET'
              : 'policy-changed',
      );
      expect(https).toEqual(
        mode === 'dns-change' || mode === 'redirect' ? ['/robots.txt'] : [],
      );
      if (mode === 'dns-change' || mode === 'redirect') {
        expect(
          await e.db
            .prepare('SELECT stopped FROM r10_first_operation')
            .first('stopped'),
        ).toBe(1);
      }
    }
  },
  20_000,
);

it.each(['receipt', 'uncertain', 'no-approval'])(
  'allows only the approved first private Telegram copy (%s)',
  async (mode) => {
    const e = await fixture();
    await seedOne(e.catalog, sample('fact'));
    await e.delivery.preferences('reader-a', '1100', pref(), 0);
    const { copy, manage } = await queued(e);
    const operation = await firstOperation(e);
    const secrets = {
      botToken: '12345:' + 'a'.repeat(28),
      botUsername: 'fixture_astronomy_bot',
      chatId: '1100',
      userId: '1100',
    };
    const hash = await e.db
      .prepare('SELECT body_hash FROM r07_outbox WHERE id=?')
      .bind(copy)
      .first<string>('body_hash');
    await e.db
      .prepare(
        'INSERT INTO r10_first_operation(singleton,telegram_until,telegram_delivery,telegram_body_hash,telegram_binding_hash) VALUES(1,?,?,?,?)',
      )
      .bind(
        mode === 'no-approval' ? null : e.clock() + 600_000,
        copy,
        hash,
        await privateTelegramBindingHash(secrets),
      )
      .run();
    const calls: string[] = [];
    const mock = (async (input: URL | string, init: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe('https://api.telegram.org');
      const method = url.pathname.split('/').at(-1)!;
      calls.push(method);
      if (method === 'getMe')
        return Response.json({
          ok: true,
          result: { id: 5, is_bot: true, username: secrets.botUsername },
        });
      if (method === 'getChat')
        return Response.json({
          ok: true,
          result: { id: 1100, type: 'private' },
        });
      expect(method).toBe('sendMessage');
      const payload = JSON.parse(String(init.body));
      expect(payload.chat_id).toBe('1100');
      expect(payload).not.toHaveProperty('photo');
      if (mode === 'uncertain') throw Error('response lost');
      return Response.json({
        ok: true,
        result: {
          chat: { type: 'private', id: 1100 },
          message_id: 7,
          text: payload.text,
        },
      });
    }) as typeof fetch;
    const wire = new FirstArticleTelegram(operation, secrets, mock, e.clock);
    expect(await e.delivery.dispatchFirstArticle(manage, wire)).toMatchObject({
      state: 'unchanged',
    });
    const outcome = await e.delivery.dispatchFirstArticle(copy, wire);
    expect(outcome.state).toBe(
      mode === 'receipt' ? 'sent' : mode === 'uncertain' ? 'uncertain' : 'held',
    );
    expect(await e.delivery.dispatchFirstArticle(copy, wire)).toMatchObject({
      state: 'unchanged',
    });
    expect(calls).toEqual(
      mode === 'no-approval' ? [] : ['getMe', 'getChat', 'sendMessage'],
    );
    if (mode === 'uncertain') {
      expect(
        await e.db
          .prepare('SELECT next_attempt FROM r07_outbox WHERE id=?')
          .bind(copy)
          .first('next_attempt'),
      ).toBeNull();
      expect(
        await e.db
          .prepare('SELECT stopped FROM r10_first_operation')
          .first('stopped'),
      ).toBe(1);
    }
  },
  25_000,
);

async function nasaIntake(e: Fixture, feed: () => Response) {
  const candidate = scienceSourceCandidates.find(({ id }) => id === 'nasa');
  if (!candidate) throw Error('NASA_CANDIDATE_MISSING');
  const { profile } = candidate;
  const sourceUrl = new URL(profile.documentPaths[0]!, profile.documentOrigin);
  const at = new Date(seedTime).toISOString();
  const expires = new Date(seedTime + 6 * 86_400_000).toISOString();
  const source = {
    ...sourceFixture('rss'),
    id: candidate.id,
    officialUrl: sourceUrl.href,
    allowedHosts: [sourceUrl.hostname],
    checkedAt: at,
    termsReviewedAt: at,
    robotsCheckedAt: at,
    minIntervalSeconds: candidate.minimumIntervalHours * 3600,
  };
  const robots = 'User-agent: *\nAllow: /news-release/feed/\n';
  const approval = {
    ...approvalFixture(source),
    reviewedAt: at,
    expiresAt: expires,
    scopePaths: [sourceUrl.pathname],
    robotsDigest: await digest(robots),
    robotsAbsenceApproved: false,
    minIntervalSeconds: source.minIntervalSeconds,
  };
  const snapshot = { source, approval };
  const fingerprint = await approvalFingerprint(snapshot);
  const target = {
    sourceId: source.id,
    lane: 'astronomy',
    kind: 'news',
  } as const;
  await e.db
    .prepare(
      'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES (?,?,?,?,?,?,?)',
    )
    .bind(
      source.id,
      target.lane,
      fingerprint,
      Date.parse(expires),
      sourceUrl.origin,
      JSON.stringify(approval.scopePaths),
      target.kind,
    )
    .run();

  const calls: string[] = [];
  const store = new IsolatedCollectionStore(e.db);
  const runner = new ScheduledCollector(
    store,
    async (id) => (id === source.id ? snapshot : null),
    fixtureTransport((url) => {
      e.advance(e.clock() + 1100);
      if (url.href === `${sourceUrl.origin}/robots.txt`)
        return new Response(robots, {
          headers: { 'Content-Type': 'text/plain' },
        });
      expect(url.href).toBe(sourceUrl.href);
      return feed();
    }, calls),
    e.clock,
    { maxRequests: 2, maxRedirects: 0, maxRetries: 0 },
  );
  const signal = AbortSignal.timeout(30_000);
  const run = (slot: number) =>
    runner.tick(target, slot, observation(e.clock()), signal);
  return {
    calls,
    expires,
    fingerprint,
    profile,
    run,
    signal,
    sourceUrl,
    store,
    target,
  };
}

it('takes a synthetic NASA RSS capture to one consented Telegram copy with no live requests', async () => {
  const e = await fixture();
  const articleUrl = 'https://www.nasa.gov/news-release/isolated-fixture/';
  const published = '2026-12-05T00:00:00.000Z';
  const nasa = await nasaIntake(
    e,
    () =>
      new Response(
        `<rss version="2.0"><channel><title>NASA fixture</title><item><guid>isolated-fixture</guid><title>Fixture article</title><link>${articleUrl}</link><description>Synthetic release, never fetched from NASA.</description><pubDate>${new Date(published).toUTCString()}</pubDate></item></channel></rss>`,
        { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } },
      ),
  );
  const result = await nasa.run(seedTime);
  expect(result).toMatchObject({ state: 'captured', requests: 2 });
  if (result.state !== 'captured') throw Error('NASA_CAPTURE_MISSING');
  expect(nasa.calls).toEqual([
    `${nasa.sourceUrl.origin}/robots.txt`,
    nasa.sourceUrl.href,
  ]);
  const capture = await nasa.store.capture(result.captureId, e.clock());
  if (!capture) throw Error('NASA_CAPTURE_MISSING');
  const key = await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ]);
  if (!('publicKey' in key)) throw Error('NASA_FIXTURE_KEY_PAIR_MISSING');
  const keys = new Map([
    [
      'fixture-key',
      {
        key: key.publicKey,
        lane: 'astronomy' as const,
        notBefore: seedTime,
        notAfter: Date.parse(nasa.expires),
      },
    ],
  ]);
  const wire = await sealCapture(
    capture,
    'fixture-key',
    key.privateKey,
    e.clock(),
  );
  const scope = { ...nasa.target, url: nasa.sourceUrl.href };
  expect(
    await nasa.store.receive(
      wire.replace('fixture-key', 'other-key'),
      keys,
      e.clock(),
      scope,
    ),
  ).toBe('invalid-signature');
  expect(await nasa.store.receive(wire, keys, e.clock(), scope)).toBe(
    'accepted',
  );
  expect(await nasa.store.receive(wire, keys, e.clock(), scope)).toBe(
    'duplicate',
  );

  const quarantine = new ScienceQuarantine(e.db, e.clock);
  expect(
    await quarantine.consume(
      capture.id,
      { ...nasa.target, initialUrl: scope.url, profile: nasa.profile },
      observation(e.clock()),
      nasa.signal,
    ),
  ).toMatchObject({ state: 'quarantined', changed: 1, nextUrl: null });
  const id = await e.db.prepare('SELECT id FROM r03_item').first<string>('id');
  if (!id) throw Error('NASA_QUARANTINE_MISSING');
  expect(
    await e.catalog.allowSource({
      id: nasa.target.sourceId,
      version: nasa.fingerprint,
      validUntil: nasa.expires,
      classes: [nasa.profile.sourceClass],
    }),
  ).toBe(true);
  expect(
    await e.catalog.ingest(
      id,
      {
        titleJa: '合成の天文ニュース',
        summaryJa: '公開日の付いた検証用の資料です。',
        textOrigin: 'original-editorial',
      },
      { revision: 0, epoch: 0 },
    ),
  ).toMatchObject({ state: 'saved' });
  const body = await e.db
    .prepare('SELECT body FROM r04_revision WHERE id=?')
    .bind(id)
    .first<string>('body');
  if (!body) throw Error('NASA_DRAFT_MISSING');
  const item = JSON.parse(body);
  expect(item).toMatchObject({
    publishedAt: published,
    sources: [{ originalUrl: articleUrl }],
    textRights: [],
  });
  const expected = { revision: 2, epoch: 2 };
  expect(
    await e.catalog.append(
      JSON.stringify({
        ...item,
        revision: {
          ...item.revision,
          number: 2,
          previous: 1,
          change: 'update',
          reasonJa: '合成資料の権利確認',
        },
        textRights: [
          grant('republish', 'app'),
          grant('link', 'source-link'),
          grant('link', 'x'),
          grant('republish', 'x'),
          grant('link', 'telegram'),
          grant('republish', 'telegram'),
        ],
      }),
      emptyInput,
      { revision: 1, epoch: 1 },
    ),
  ).toMatchObject({ state: 'saved' });
  expect(
    await e.catalog.compareEvidence(id, expected, 'fixture-reviewer', [
      {
        target: 'document',
        sourceId: nasa.target.sourceId,
        document: item.sources[0].documentVersion,
        excerpt: '合成の原文と照合しました。',
        interpretation: 'supports',
      },
    ]),
  ).toMatchObject({ state: 'compared' });
  expect(
    await e.catalog.approve(
      id,
      expected,
      'fixture-reviewer',
      '合成資料の承認',
      nasa.expires,
    ),
  ).not.toMatchObject({ state: 'visible' });
  expect(
    await e.catalog.approve(
      id,
      expected,
      'fixture-editor',
      '合成資料の承認',
      nasa.expires,
    ),
  ).toMatchObject({ state: 'visible' });

  const x = await approve(e, id, 'x');
  const copyText = (await e.studio.preview(x.id))!.preview!.parts[0]!.text;
  expect(copyText).toContain(articleUrl);
  expect(validateLength(copyText).valid).toBe(true);
  const telegram = await approve(e, id, 'telegram');
  expect(await e.delivery.schedule('reader-a', telegram.id)).toBeNull();
  expect(
    await e.delivery.preferences(
      'reader-a',
      '1100',
      pref(1, {
        categories: Object.fromEntries(
          contentKinds.map((kind) => [
            kind,
            kind === 'news' ? 'immediate' : 'off',
          ]),
        ),
      }),
      0,
    ),
  ).toBe(true);
  expect(await e.delivery.schedule('reader-a', telegram.id)).not.toBeNull();
  const copy = (await e.delivery.assemble('reader-a'))!.parts.find(
    ({ part }) => part === 'copy',
  );
  if (!copy) throw Error('NASA_TELEGRAM_DRAFT_MISSING');
  expect(await e.delivery.dispatch(copy.id, e.simulator)).toMatchObject({
    state: 'sent',
  });
  expect(await e.delivery.dispatch(copy.id, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  expect(e.simulator.requests).toHaveLength(1);
  expect(e.simulator.requests[0]?.payload).toMatchObject({
    chat_id: '1100',
    text: expect.stringContaining(copyText),
    reply_markup: { inline_keyboard: [[{ copy_text: { text: copyText } }]] },
  });
  expect(e.simulator.requests[0]?.payload).not.toHaveProperty('photo');

  const early = seedTime + 9 * 3_600_000;
  e.advance(early);
  expect(await nasa.run(early)).toMatchObject({ state: 'blocked' });
  expect(nasa.calls).toHaveLength(2);
}, 35_000);

it('refuses a redirect in the one-cycle NASA RSS fixture before any redirected request', async () => {
  const e = await fixture();
  const nasa = await nasaIntake(e, () =>
    Response.redirect('https://www.nasa.gov/news-release/feed/?offset=1'),
  );
  expect(await nasa.run(seedTime)).toMatchObject({
    state: 'failed',
    code: 'unsafe-redirect',
  });
  expect(nasa.calls).toEqual([
    `${nasa.sourceUrl.origin}/robots.txt`,
    nasa.sourceUrl.href,
  ]);
  expect(
    await e.db.prepare('SELECT COUNT(*) AS n FROM r02_outbox').first('n'),
  ).toBe(0);
}, 20_000);

it('delivers a separately approved Japanese X draft through only one simulated Telegram copy', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('fact'));
  const x = await approve(e, 'r07-fact', 'x');
  const rendered = (await e.studio.preview(x.id))!.preview!;
  expect(rendered.parts).toHaveLength(1);
  const copyText = rendered.parts[0]!.text;
  expect(validateLength(copyText).valid).toBe(true);
  expect(await e.delivery.preferences('reader-a', '1100', pref(), 0)).toBe(
    true,
  );
  const { copy } = await queued(e);
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'sent',
  });
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  expect(e.simulator.requests).toHaveLength(1);
  expect(e.simulator.requests[0]?.payload).toMatchObject({
    text: expect.stringContaining(copyText),
    link_preview_options: { is_disabled: true },
    ...(copyText.length <= 256
      ? {
          reply_markup: {
            inline_keyboard: [[{ copy_text: { text: copyText } }]],
          },
        }
      : {}),
  });
}, 35000);

it('preserves a valid X draft exceeding the Telegram clipboard limit in the message body', async () => {
  const e = await fixture();
  const sourceUrl = 'https://example.jp/r07/' + 'a'.repeat(259);
  await seedOne(e.catalog, sample('fact', { sourceUrl }));
  const x = await approve(e, 'r07-fact', 'x');
  const parts = (await e.studio.preview(x.id))!.preview!.parts;
  expect(parts).toHaveLength(1);
  const text = parts[0]!.text;
  expect(text.length).toBeGreaterThan(256);
  expect(validateLength(text).valid).toBe(true);
  await e.delivery.preferences('reader-a', '1100', pref(), 0);
  const { copy } = await queued(e);
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'sent',
  });
  const payload = e.simulator.requests[0]!.payload;
  expect(payload.text).toContain('〔本文からコピー〕\n' + text);
  expect(payload).not.toHaveProperty('reply_markup');
}, 35000);

it('keeps the source and supported detail when the Japanese summary repeats the headline', async () => {
  const e = await fixture();
  const item = sample('fact');
  item.content.summaryJa = item.content.titleJa;
  await seedOne(e.catalog, item);
  const x = await approve(e, item.content.id, 'x');
  const draft = (await e.studio.preview(x.id))!.preview!;
  expect(draft.parts).toHaveLength(1);
  const part = draft.parts[0]!.text;
  expect(part.split(item.content.titleJa)).toHaveLength(2);
  expect(part).toContain(item.content.sources[0]!.originalUrl);
  expect(part).toContain('光年は距離の単位');
  expect(validateLength(part).valid).toBe(true);
}, 35000);

it('keeps representative, original and page links behind independent rights approval', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('celestial-object'));
  const fixturePhoto = sample('official-photo', { photo: 'attachment' });
  const media = fixturePhoto.content.media[0]!;
  media.representativeUrl = 'https://example.jp/r07/rep.jpg';
  const articleUrl = fixturePhoto.content.sources[0]!.originalUrl;
  media.sourceUrl = articleUrl;
  expect(media.originalUrl).toBeTruthy();
  fixturePhoto.extra.photoDetails[0]!.thumbnailRights = [
    {
      ...media.rights.find(
        (right) => right.channel === 'telegram' && right.action === 'republish',
      )!,
    },
    {
      ...media.rights.find(
        (right) => right.channel === 'telegram' && right.action === 'republish',
      )!,
      action: 'modify',
    },
  ];
  await seedOne(e.catalog, fixturePhoto);
  const draft = await e.studio.target(fixturePhoto.content.id, 'telegram');
  expect(draft).toMatchObject({
    state: 'draft',
    text: expect.stringContaining('代表画像 ' + media.representativeUrl),
  });
  expect(draft).toMatchObject({
    text: expect.stringContaining('高解像度原版 ' + media.originalUrl),
  });
  expect(draft).toMatchObject({
    text: expect.stringContaining('公式記事・画像掲載元 ' + articleUrl),
  });
  if (!draft || !('text' in draft)) throw new Error('Missing Telegram draft');
  expect(draft.text.split(articleUrl)).toHaveLength(2);
  expect(draft).toMatchObject({
    text: expect.stringContaining(media.credit ?? 'missing-credit'),
  });
}, 35000);

for (const [index, names] of [
  contentKinds.slice(0, 6),
  contentKinds.slice(6),
].entries()) {
  it('creates approved-fact Japanese drafts for six kinds in group ' +
    (index + 1), async () => {
    const e = await fixture(true);
    const sources = new Set<string>();
    for (const kind of names) {
      const id = 'r07-' + kind;
      const proposed = (await e.studio.prepare(id, 'x'))!;
      const copy = (await e.studio.preview(proposed.id))!.preview!;
      expect(copy.state).toBe('draft');
      expect(copy.kind).toBe(kind);
      expect(copy.origin).toBe('original-editorial');
      expect(copy.parts.length).toBeGreaterThan(0);
      sources.add(copy.sourceUrl!);
      for (const part of copy.parts) {
        expect(validateLength(part.text)).toMatchObject({
          valid: true,
          weightedLength: part.weightedLength,
        });
        expect(part.weightedLength).toBeLessThanOrEqual(280);
        expect(part.text).toContain(copy.sourceUrl);
        expect(part.text).toMatch(/#[\p{Script=Han}]+/u);
      }
      if (kind === 'research') {
        expect(copy.text).toContain('査読前');
        expect(copy.text).toContain('仮説');
        expect(copy.text).toContain('arXiv：2612.12345v2');
        expect(
          copy.parts.every((part) =>
            part.text.includes('実際の銀河に一般化できません'),
          ),
        ).toBe(true);
        expect(
          await e.studio.approve(
            proposed.id,
            proposed.fingerprint,
            'test-staff',
          ),
        ).toBe(false);
      }
      if (kind === 'history') {
        expect(copy.text).toContain('1900年2月');
        expect(copy.text).not.toContain('1900年2月1日');
      }
      if (kind === 'equipment') expect(copy.text).toContain('0.08 ±0.002 m');
      if (kind === 'space-weather') {
        expect(copy.text).toContain('誤差は未確認');
        expect(copy.text).toContain('観測結果ではありません');
      }
      const telegram = await e.studio.prepare(id, 'telegram');
      expect(telegram?.state).toBe('draft');
    }
    expect(sources.size).toBe(6);
  }, 35000);
}

it('preserves mandatory text and exact URLs across an X thread or holds a long claim', () => {
  const link = 'https://example.jp/report';
  const caveat = 'この結果は試料の範囲内です。';
  const credit = 'クレジット：合成資料';
  const title = '天文資料（1/8）🌙';
  const reporting = ['銀河'.repeat(41), '観測'.repeat(41)];
  const parts = planX(
    title,
    reporting,
    [caveat],
    [credit, link, '#天文'],
    [link],
  );
  expect(parts).toHaveLength(2);
  for (const [i, part] of parts.entries()) {
    expect(part.text).toContain(title + '（' + (i + 1) + '/2）');
    expect(part.text).toContain(caveat);
    expect(part.text).toContain(credit);
    expect(part.text).toContain(link);
  }
  expect(
    planX(title, ['超過'.repeat(300)], [caveat], [credit, link], [link]),
  ).toEqual([]);
  expect(
    planX(title, ['https://unexpected.example/'], [], [link], [link]),
  ).toEqual([]);
});

it('tests distinct source, text, translation, original, thumbnail, link and absent rights', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('celestial-object'));
  await seedOne(e.catalog, sample('official-photo', { photo: 'thumbnail' }));
  await seedOne(
    e.catalog,
    sample('official-photo', { id: 'r07-photo-linked', photo: 'link' }),
  );
  await seedOne(
    e.catalog,
    sample('official-photo', { id: 'r07-photo-original', photo: 'attachment' }),
  );
  e.advance(seedTime + 86400000);
  await seedOne(
    e.catalog,
    sample('official-photo', { id: 'r07-photo-hidden', photo: 'hidden' }),
  );
  await seedOne(e.catalog, sample('fact', { translated: true }));
  const thumb = await e.studio.target('r07-official-photo', 'telegram');
  expect(thumb).toMatchObject({
    state: 'draft',
    preview: [{ variant: 'thumbnail', credits: ['星空ひろば 合成画像'] }],
  });
  const original = await e.studio.target('r07-photo-original', 'telegram');
  expect(original).toMatchObject({
    state: 'draft',
    preview: [{ variant: 'original' }],
  });
  expect(await e.studio.target('r07-photo-linked', 'telegram')).toMatchObject({
    state: 'draft',
    preview: [{ variant: 'link', url: 'https://example.jp/r07/photo-source' }],
  });
  expect(await e.studio.target('r07-photo-hidden', 'telegram')).toMatchObject({
    state: 'editorial-wait',
    preview: [],
  });
  expect(await e.studio.target('r07-fact', 'x')).toMatchObject({
    state: 'rights-wait',
  });
  expect(await e.studio.target('r07-fact', 'telegram')).toMatchObject({
    state: 'draft',
    origin: 'translated',
  });
  await e.catalog.revokeSource('r07-source', 'r07-fixture-1');
  expect(await e.studio.target('r07-photo-linked', 'telegram')).toMatchObject({
    state: 'verification-wait',
  });
}, 35000);

it('uses current catalogue IDs and aliases, exposes ambiguity, and accepts personal X only', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('celestial-object'));
  await seedOne(
    e.catalog,
    sample('celestial-object', { id: 'r07-ic-other', astronomyAlias: true }),
  );
  for (const [q, item] of [
    ['Ｍ ３１', 'r07-celestial-object'],
    ['NGC 224', 'r07-celestial-object'],
    ['IC 93', 'r07-ic-other'],
  ]) {
    const r = await e.call('object-lookup?q=' + encodeURIComponent(q!));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({
      selectionRequired: false,
      items: [{ id: item }],
    });
  }
  const r = await e.call('object-lookup?q=Andromeda%20Galaxy');
  const ambig = (await r.json()) as {
    selectionRequired: boolean;
    items: unknown[];
  };
  expect(ambig.selectionRequired).toBe(true);
  expect(ambig.items).toHaveLength(2);
  const draft = (await e.studio.prepare('r07-celestial-object', 'x', true))!;
  const copy = (await e.studio.preview(draft.id))!.preview!;
  expect(copy).toMatchObject({ purpose: 'personal-photo', preview: [] });
  expect(copy.text).toContain('【撮影した天体】アンドロメダ銀河');
  expect(copy.text).not.toContain('距離');
  await expect(
    e.studio.prepare('r07-ic-other', 'telegram', true),
  ).rejects.toThrow('DRAFT_INPUT');
}, 30000);

it('keeps manual publication idempotent and version-fenced, and treats related drafts as review only', async () => {
  const e = await fixture();
  const current = await seedOne(e.catalog, sample('fact'));
  await seedOne(e.catalog, sample('fact', { id: 'r07-fact-other' }));
  const first = await approve(e, 'r07-fact', 'x');
  const other = await approve(e, 'r07-fact-other', 'x');
  expect((await e.studio.prepare('r07-fact', 'x'))?.id).toBe(first.id);
  expect(await e.studio.relatedDrafts(first.id)).toContainEqual(
    expect.objectContaining({ id: other.id, reason: 'similar-title' }),
  );
  await expect(
    e.studio.recordPosted(
      first.id,
      first.fingerprint,
      'staff',
      'https://x.com.evil.example/a/status/1',
    ),
  ).rejects.toThrow('INVALID_POST_URL');
  const url = 'https://x.com/fictional/status/42';
  const receipt = await e.studio.recordPosted(
    first.id,
    first.fingerprint,
    'staff',
    url,
  );
  expect(receipt?.postedAt).toBe(seedTime);
  expect(
    await e.studio.recordPosted(first.id, first.fingerprint, 'staff', url),
  ).toEqual(receipt);
  expect(
    await e.studio.recordPosted(other.id, other.fingerprint, 'staff', url),
  ).toBeNull();
  e.advance(seedTime + 86400000);
  await seedOne(e.catalog, sample('fact', { revision: 2, correction: true }), {
    revision: 1,
    epoch: current.epoch,
  });
  expect(await e.studio.preview(first.id)).toMatchObject({
    state: 'correction-required',
    preview: null,
    publication: receipt,
  });
  const revised = await approve(e, 'r07-fact', 'x');
  expect(revised.id).not.toBe(first.id);
  expect((await e.studio.preview(revised.id))?.preview?.text).toContain(
    '【訂正】',
  );
}, 30000);

it('fences withdrawn copies and creates a distinct text-free correction notice for a prior recipient', async () => {
  const e = await fixture();
  const current = await seedOne(e.catalog, sample('fact'));
  expect(await e.delivery.preferences('reader-a', '1100', pref(), 0)).toBe(
    true,
  );
  expect(await e.delivery.preferences('reader-b', '1101', pref(), 0)).toBe(
    true,
  );
  const original = await queued(e);
  expect(await e.delivery.dispatch(original.copy, e.simulator)).toMatchObject({
    state: 'sent',
  });
  const evidence = {
    target: 'document',
    sourceId: 'r07-source',
    document: 'sample-1',
    excerpt: '資料は正式に撤回されました。',
    interpretation: 'contradicts' as const,
  };
  expect(
    (
      await e.catalog.hold(
        'r07-fact',
        { revision: 1, epoch: current.epoch },
        'fixture-editor',
        '撤回',
        evidence,
        'withdrawal',
      )
    ).state,
  ).toBe('withdrawal');
  expect(await e.studio.preview(original.draft.id)).toMatchObject({
    state: 'withdrawn',
    preview: null,
  });
  expect(await e.delivery.dispatch(original.manage, e.simulator)).toMatchObject(
    { state: 'held' },
  );
  const withdrawn = await approve(e, 'r07-fact', 'telegram', true);
  expect((await e.studio.preview(withdrawn.id))?.preview?.text).not.toContain(
    '光年',
  );
  expect(await e.delivery.schedule('reader-b', withdrawn.id)).toBeNull();
  expect(await e.delivery.schedule('reader-a', withdrawn.id)).not.toBeNull();
  const next = await e.delivery.assemble('reader-a');
  expect(
    await e.delivery.dispatch(next!.parts[0]!.id, e.simulator),
  ).toMatchObject({ state: 'sent' });
  expect(e.simulator.requests).toHaveLength(2);
}, 30000);

it('computes JST cross-midnight quiet, daily and weekly delivery and parses only app-inbox preferences', () => {
  const late = Date.parse('2026-12-06T15:05:00Z');
  const setting = readPreferences(pref())!;
  expect(deliveryWindow(setting, 'fact', 35, late)?.due).toBe(
    Date.parse('2026-12-06T22:00:00Z'),
  );
  expect(deliveryWindow(setting, 'equipment', 35, late)).toEqual({
    cadence: 'daily',
    due: Date.parse('2026-12-06T22:30:00Z'),
    key: '2026-12-07',
  });
  expect(deliveryWindow(setting, 'history', 35, late)).toEqual({
    cadence: 'weekly',
    due: Date.parse('2026-12-07T00:00:00Z'),
    key: '2026-12-07',
  });
  expect(deliveryWindow(setting, 'news', 99, late)).toBeNull();
  expect(readPreferences(pref(1, { weeklyDay: 8 }))).toBeNull();
  expect(
    readPreferences(
      pref(1, { quietHours: { startLocal: '07:00', endLocal: '07:00' } }),
    ),
  ).toBeNull();
  expect(
    readMemberPreferences({
      ...pref(),
      version: 1,
      channel: 'telegram',
      correctionNotices: true,
    }),
  ).toBeNull();
  expect(
    readMemberPreferences({
      ...pref(),
      version: 1,
      channel: 'app-inbox',
      correctionNotices: false,
    }),
  ).toMatchObject({ correctionNotices: false });
});

it('assembles daily and weekly Japanese digests with approved items and independent A/B', async () => {
  const e = await fixture();
  for (const name of ['equipment', 'observing-guide', 'history'] as const)
    await seedOne(e.catalog, sample(name));
  expect(await e.delivery.preferences('reader-a', '1100', pref(), 0)).toBe(
    true,
  );
  const approvals = [];
  for (const name of ['equipment', 'observing-guide', 'history'] as const) {
    const draft = await approve(e, 'r07-' + name, 'telegram');
    approvals.push(await e.delivery.schedule('reader-a', draft.id));
    expect(await e.delivery.schedule('reader-a', draft.id)).toBeNull();
  }
  expect(await e.delivery.assemble('reader-a')).toBeNull();
  e.advance(approvals[0]!.due);
  const daily = (await e.delivery.assemble('reader-a'))!;
  expect(
    await e.delivery.dispatch(daily.parts[1]!.id, e.simulator),
  ).toMatchObject({ state: 'unchanged' });
  expect(
    await e.delivery.dispatch(daily.parts[0]!.id, e.simulator),
  ).toMatchObject({ state: 'sent' });
  expect(
    await e.delivery.dispatch(daily.parts[1]!.id, e.simulator),
  ).toMatchObject({ state: 'sent' });
  const [copy, management] = e.simulator.requests.map((x) => x.payload.text);
  expect(copy).toContain('日次まとめ');
  expect(copy).toContain('はじめての星空観察');
  expect(copy).toContain('口径と倍率を区別する');
  expect(management).toContain('天文配信の確認');
  expect(management).not.toContain('はじめての星空観察');
  expect(await e.delivery.assemble('reader-a')).toBeNull();
  e.advance(approvals[2]!.due);
  const weekly = (await e.delivery.assemble('reader-a'))!;
  expect(
    await e.delivery.dispatch(weekly.parts[0]!.id, e.simulator),
  ).toMatchObject({ state: 'sent' });
  expect(e.simulator.requests[2]?.payload.text).toContain('週次まとめ');
}, 30000);

it('holds scheduled content when consent changes or current verification lapses', async () => {
  const e = await fixture();
  await seedOne(
    e.catalog,
    sample('fact', { expires: '2026-12-13T00:00:00.000Z' }),
  );
  expect(await e.delivery.preferences('reader-a', '1100', pref(), 0)).toBe(
    true,
  );
  expect(await e.delivery.preferences('reader-b', '1101', pref(), 0)).toBe(
    true,
  );
  const { copy, draft } = await queued(e);
  expect(await e.delivery.preferences('reader-a', '2888', pref(2), 1)).toBe(
    false,
  );
  expect(
    await e.delivery.preferences(
      'reader-a',
      '1100',
      pref(2, { enabled: false }),
      1,
    ),
  ).toBe(true);
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'held',
  });
  await e.delivery.schedule('reader-b', draft.id);
  const batch = (await e.delivery.assemble('reader-b'))!;
  e.advance(Date.parse('2026-12-13T00:00:00.000Z'));
  expect(
    await e.delivery.dispatch(batch.parts[0]!.id, e.simulator),
  ).toMatchObject({ state: 'held' });
  expect(e.simulator.requests).toHaveLength(0);
}, 30000);

it('replays a known 429 after Retry-After, reconciles an unknown response by exact echo, and leaves confirmed A alone', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('fact'));
  await e.delivery.preferences('reader-a', '1100', pref(), 0);
  const { copy, manage, draft } = await queued(e);
  const preview = (await e.studio.preview(draft.id))!.preview!;
  e.simulator.faults.push(() => ({
    status: 429,
    body: { parameters: { retry_after: 2 } },
  }));
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'failed',
  });
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  e.advance(e.clock() + 2000);
  const result = await Promise.allSettled([
    e.delivery.dispatch(copy, e.simulator),
    e.delivery.dispatch(copy, e.simulator),
  ]);
  expect(
    result.filter((x) => x.status === 'fulfilled' && x.value.state === 'sent'),
  ).toHaveLength(1);
  expect(e.simulator.requests[1]?.payload.text).toBe(preview.text);
  expect(e.simulator.requests[1]?.payload.link_preview_options).toEqual({
    is_disabled: true,
  });
  e.simulator.faults.push((request) => {
    e.simulator.messages.set(420, {
      message_id: 420,
      text: request.payload.text,
      chat: { id: request.payload.chat_id },
    });
    return { status: 503, body: {} };
  });
  expect(await e.delivery.dispatch(manage, e.simulator)).toMatchObject({
    state: 'uncertain',
  });
  expect(await e.delivery.dispatch(manage, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  expect(await e.delivery.reconcile(manage, 421, e.simulator)).toBe(false);
  expect(await e.delivery.reconcile(manage, 420, e.simulator)).toBe(true);
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  expect(e.simulator.requests).toHaveLength(3);
}, 30000);

it('recovers a lease before dispatch but keeps an interrupted transfer uncertain', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('fact'));
  await e.delivery.preferences('reader-a', '1100', pref(), 0);
  const { copy, manage } = await queued(e);
  const expire = e.clock() - 1000;
  const set = (id: string, started: number | null) =>
    e.studio
      .sql(
        "UPDATE r07_outbox SET state='sending',owner=?,lease=?,attempts=1,started=? WHERE id=?",
        'worker-fixture',
        expire,
        started,
        id,
      )
      .run();
  await set(copy, null);
  await set(manage, expire - 1000);
  expect(await e.delivery.recoverExpired()).toEqual(
    expect.arrayContaining([
      { id: copy, state: 'pending' },
      { id: manage, state: 'uncertain' },
    ]),
  );
  expect(await e.delivery.recoverExpired()).toEqual([]);
  expect(e.simulator.requests).toHaveLength(0);
  expect(await e.delivery.dispatch(copy, e.simulator)).toMatchObject({
    state: 'sent',
  });
  expect(await e.delivery.dispatch(manage, e.simulator)).toMatchObject({
    state: 'unchanged',
  });
  expect(e.simulator.requests).toHaveLength(1);
  expect(
    (await e.db.prepare('PRAGMA foreign_key_check').all()).results,
  ).toEqual([]);
  await expect(
    e.db.batch([
      e.db.prepare("UPDATE r07_outbox SET state='held' WHERE id=?").bind(copy),
      e.db
        .prepare("UPDATE r07_outbox SET batch='invalid-fk' WHERE id=?")
        .bind(manage),
    ]),
  ).rejects.toThrow();
  expect(
    await e.db
      .prepare('SELECT state FROM r07_outbox WHERE id=?')
      .bind(copy)
      .first('state'),
  ).toBe('sent');
}, 30000);

it('restricts draft operations to the operator and stops when account headroom cannot be confirmed', async () => {
  const e = await fixture();
  expect(
    (
      await e.call('x-drafts', 'GET', undefined, {
        authorization: 'Bearer app-member',
      })
    ).status,
  ).toBe(404);
  expect(
    (await e.call('x-drafts', 'GET', undefined, { cookie: 'session=isolated' }))
      .status,
  ).toBe(404);
  expect((await e.call('x-drafts')).status).toBe(200);
  const noBudget = new EditorialStudio(e.db, e.catalog, () => null, e.clock);
  expect(await noBudget.budget()).toBe(false);
  for (let i = 0; i < 22; i++) expect(await e.studio.budget()).toBe(true);
  expect(await e.studio.budget()).toBe(false);
  expect((await e.call('x-drafts')).status).toBe(503);
  e.advance(e.clock() + 86400000);
  expect(await e.studio.budget()).toBe(true);
  expect(e.simulator.requests).toHaveLength(0);
}, 30000);

it('matches the mobile member inbox wire fixture without admitting a Telegram preference', () => {
  const fixture = JSON.parse(
    readFileSync(
      'app/hoshizora_hiroba/test/r07_science_preferences.json',
      'utf8',
    ),
  );
  expect(readMemberPreferences(fixture)).toEqual(fixture);
  expect(readMemberPreferences({ ...fixture, channel: 'telegram' })).toBeNull();
});

it('previews an original current Verified event through the workshop without duplicating its Outbox', async () => {
  const e = await fixture();
  for (const filename of readdirSync('migrations')
    .filter((path) => path.endsWith('.sql'))
    .sort()) {
    for (const query of readFileSync('migrations/' + filename, 'utf8')
      .split(';')
      .map((sql) => sql.trim())
      .filter(Boolean))
      await e.db.prepare(query).run();
  }
  await e.db
    .prepare(
      "INSERT INTO deployment_identity VALUES(1,'staging','astro-events-jp-staging',2,?)",
    )
    .bind(NOW)
    .run();
  const { ctx, packet } = await verificationFixture();
  const c = ctx.candidate;
  await new D1SourceRegistry(e.db).register(ctx.source);
  const statement = (query: string, ...values: unknown[]) =>
    e.db.prepare(query).bind(...values);
  await e.db.batch([
    statement(
      'INSERT INTO source_approvals VALUES(?,?,?)',
      ctx.source.id,
      JSON.stringify(ctx.approval),
      NOW,
    ),
    statement(
      'INSERT INTO event_candidates(candidate_id,source_id,official_url,fingerprint,payload,first_seen_at,last_seen_at) VALUES(?,?,?,?,?,?,?)',
      c.id,
      c.sourceId,
      c.officialUrl,
      c.fingerprint,
      JSON.stringify(c),
      NOW,
      NOW,
    ),
    statement(
      'INSERT INTO candidate_versions VALUES(?,?,?,?)',
      c.id,
      c.fingerprint,
      JSON.stringify(c),
      NOW,
    ),
    statement(
      'INSERT INTO collection_documents(source_id,url,digest,succeeded_at,changed_at,complete) VALUES(?,?,?,?,?,1)',
      c.sourceId,
      c.originalUrl,
      'a'.repeat(64),
      NOW,
      NOW,
    ),
  ]);
  const options = {
    enabled: true,
    localOnly: true,
    clock: () => Date.parse(NOW),
  };
  const verifier = new VerificationStore(e.db, options);
  const preview = await verifier.preview(c.id, packet);
  if (!preview?.loaded || !preview.result.event)
    throw Error('Missing fixture event');
  await verifier.commit(preview.loaded, preview.result, usage);
  const event = preview.result.event.stableEventId;
  const events = new PostStore(e.db, options);
  const expected = await events.preview(event, 'observation');
  const operator = randomBytes(32).toString('hex');
  const response = await workshop(
    new Request(
      'https://editorial.fixture.local/v1/admin/event-drafts/' +
        event +
        '?kind=observation',
      {
        headers: { authorization: 'Bearer ' + operator },
      },
    ),
    {
      studio: e.studio,
      delivery: e.delivery,
      simulator: e.simulator,
      operatorHash: await digest(operator),
      events,
    },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expected);
  expect(
    await e.db.prepare('SELECT count(*) AS n FROM generated_posts').first('n'),
  ).toBe(0);
  expect(
    await e.db.prepare('SELECT count(*) AS n FROM r07_outbox').first('n'),
  ).toBe(0);
}, 35000);

it('retires old unassembled intents while retaining the draft and recording no receipt', async () => {
  const e = await fixture();
  await seedOne(e.catalog, sample('fact'));
  await e.delivery.preferences('reader-a', '1100', pref(), 0);
  const d = await approve(e, 'r07-fact', 'telegram');
  await e.delivery.schedule('reader-a', d.id);
  e.advance(e.clock() + 9 * 86400000);
  expect(await e.delivery.retireExpired()).toEqual({ retired: 1 });
  expect(await e.delivery.retireExpired()).toEqual({ retired: 0 });
  expect(await e.delivery.assemble('reader-a')).toBeNull();
  expect(await e.studio.row(d.id)).not.toBeNull();
  expect(e.simulator.requests).toHaveLength(0);
}, 30000);

it('deduplicates identical Telegram copy for one person and rechecks a grant that expires before the head', async () => {
  const e = await fixture();
  const canonical = 'https://example.jp/r07/shared-source';
  const a = sample('fact', { sourceUrl: canonical });
  const b = sample('fact', { id: 'r07-shared-copy', sourceUrl: canonical });
  const until = '2026-12-06T12:05:00.000Z';
  a.content.textRights.find(
    (right) => right.channel === 'telegram',
  )!.expiresAt = until;
  b.content.textRights.find(
    (right) => right.channel === 'telegram',
  )!.expiresAt = until;
  await seedOne(e.catalog, a);
  await seedOne(e.catalog, b);
  await e.delivery.preferences('reader-a', '1100', pref(), 0);
  const first = await approve(e, 'r07-fact', 'telegram');
  const second = await approve(e, 'r07-shared-copy', 'telegram');
  expect(first.fingerprint).not.toBe(second.fingerprint);
  expect(await e.delivery.schedule('reader-a', first.id)).not.toBeNull();
  expect(await e.delivery.schedule('reader-a', second.id)).toBeNull();
  const batch = (await e.delivery.assemble('reader-a'))!;
  e.advance(Date.parse(until));
  expect(await e.catalog.detail('r07-fact')).not.toBeNull();
  expect(
    await e.delivery.dispatch(batch.parts[0]!.id, e.simulator),
  ).toMatchObject({ state: 'held' });
  expect(e.simulator.requests).toHaveLength(0);
}, 30000);
