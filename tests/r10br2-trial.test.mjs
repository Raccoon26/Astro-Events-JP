import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import {
  ScienceQuarantine,
  scienceFixtureSchema,
} from '../src/astronomy/ingestion/quarantine';
import { CRON, ZERO } from '../src/operations/policy';
import { rehearseCloudflareSlot } from '../src/unattended/cloudflare-rehearsal';
import { sealCapture } from '../src/unattended/envelope';
import {
  officialHttpsRehearsal,
  officialRssScope,
} from '../src/unattended/official-https-rehearsal';
import {
  approvalFingerprint,
  ScheduledCollector,
} from '../src/unattended/runner';
import {
  fixtureSchema,
  IsolatedCollectionStore,
} from '../src/unattended/store';
import endpoint, { trialRssPath } from '../src/unattended/trial-endpoint';
import disabled, {
  createTrialWorker,
  trialSchema,
} from '../src/unattended/trial-worker';
import { NOW } from './collection-fixtures';
import {
  feedResponse,
  fixtureApproval,
  fixtureProfile,
  fixtureSource,
  sameDns,
} from './official-https-fixtures';

const first = Date.parse(NOW);
const step = 3 * 60 * 60_000;
const event = (scheduledTime = first, cron = CRON) => ({ scheduledTime, cron });
let mf, db, now;

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      script: 'export default {}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['TRIAL_DB'],
    }),
  );
  db = await mf.getD1Database('TRIAL_DB');
  await db.batch(
    [...trialSchema, ...fixtureSchema, ...scienceFixtureSchema].map((sql) =>
      db.prepare(sql),
    ),
  );
});
afterAll(async () => mf?.dispose());
beforeEach(async () => {
  now = first;
  await db.batch([
    ...[
      'r10br2_slots',
      'r10br2_control',
      'r03_item',
      'r03_page',
      'r03_attempt',
      'r03_state',
      'r02_outbox',
      'r02_inbox',
      'r02_attempts',
      'r02_grants',
    ].map((table) => db.prepare(`DELETE FROM ${table}`)),
    db.prepare('INSERT INTO r10br2_control (id,stopped) VALUES (1,0)'),
    ...[0, 1, 2].map((index) =>
      db
        .prepare('INSERT INTO r10br2_slots (ordinal,scheduled_at) VALUES (?,?)')
        .bind(index + 1, first + index * step),
    ),
  ]);
});
const run = (worker, scheduled = event(), TRIAL_DB = db) =>
  worker.scheduled(scheduled, { TRIAL_DB });
const count = (table) =>
  db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n');

it('keeps the two deployment candidates route-less, schedule-less and unbound', async () => {
  const candidates = [];
  for (const [file, name] of [
    ['collector', 'astro-r10br2-trial'],
    ['endpoint', 'astro-r10br2-fixture'],
  ]) {
    const config = JSON.parse(
      readFileSync(`trials/r10br2/${file}.jsonc`, 'utf8'),
    );
    const { $schema, main, compatibility_date, ...deployment } = config;
    expect($schema).toContain('wrangler/config-schema.json');
    expect(main).toBe(`${file}.ts`);
    expect(compatibility_date).toBe('2026-11-11');
    expect(deployment).toEqual({
      name,
      ...(file === 'collector'
        ? { compatibility_flags: ['global_fetch_strictly_public'] }
        : {}),
      workers_dev: false,
      preview_urls: false,
      routes: [],
      triggers: { crons: [] },
    });
    candidates.push({
      compatibilityFlags: config.compatibility_flags,
      bundle: await build({
        entryPoints: [`trials/r10br2/${main}`],
        bundle: true,
        format: 'esm',
        write: false,
      }),
    });
  }
  expect(
    (await disabled.fetch(new Request('https://example.org/'))).status,
  ).toBe(404);
  await run(disabled);
  expect(
    await db
      .prepare('SELECT count(started_at) AS n FROM r10br2_slots')
      .first('n'),
  ).toBe(0);
  const outbound = vi.fn(async () => {
    throw Error('No external I/O');
  });
  const [collector, fixture] = candidates.map(
    ({ bundle, compatibilityFlags }) =>
      new Miniflare(
        convertV4MiniflareOptions({
          modules: true,
          host: '127.0.0.1',
          port: 0,
          compatibilityDate: '2026-11-11',
          compatibilityFlags,
          script: bundle.outputFiles[0].text,
          outboundService: outbound,
        }),
      ),
  );
  try {
    const worker = await collector.getWorker();
    await worker.scheduled({ cron: CRON, scheduledTime: new Date(first) });
    expect((await collector.dispatchFetch('https://example.org/')).status).toBe(
      404,
    );
    expect(
      (await fixture.dispatchFetch(`https://example.org${trialRssPath}`))
        .status,
    ).toBe(404);
    expect(outbound).not.toHaveBeenCalled();
  } finally {
    await Promise.all([collector.dispose(), fixture.dispose()]);
  }
}, 15_000);

it('serves only fixed, query-free HTTPS requests to synthetic RSS and robots', async () => {
  const get = (url, init) =>
    endpoint.fetch(new Request(url, init), { ENDPOINT_HOST: 'example.org' });
  const base = 'https://example.org';
  const feed = await get(base + trialRssPath);
  expect(feed.status).toBe(200);
  expect(feed.headers.get('Content-Type')).toContain('application/rss+xml');
  expect(feed.headers.get('Cache-Control')).toBe('no-store');
  expect(await feed.text()).toContain('r10br2-synthetic-01');
  const robots = await get(`${base}/robots.txt`);
  expect(robots.status).toBe(200);
  expect(await robots.text()).toContain(`Allow: ${trialRssPath}`);
  for (const path of [
    '/',
    `${trialRssPath}?selector=fixture`,
    '/r10br2/fixture-only',
  ])
    expect((await get(base + path)).status).toBe(404);
  expect((await get(base + trialRssPath, { method: 'POST' })).status).toBe(404);
  expect((await get(`http://example.org${trialRssPath}`)).status).toBe(404);
  expect((await get(`https://example.net${trialRssPath}`)).status).toBe(404);
  expect(
    (await endpoint.fetch(new Request(base + trialRssPath), {})).status,
  ).toBe(404);
});

it('atomically bounds repeated scheduled events to three slots and twelve reservations', async () => {
  const requests = [];
  const collect = vi.fn(async ({ reserveRequest }) => {
    requests.push(
      await Promise.all(Array.from({ length: 5 }, () => reserveRequest())),
    );
  });
  const worker = createTrialWorker(collect, () => now);
  for (let ordinal = 0; ordinal < 4; ordinal++) {
    now = first + ordinal * step;
    await Promise.all([run(worker, event(now)), run(worker, event(now))]);
  }
  expect(collect).toHaveBeenCalledTimes(3);
  expect(requests.map((results) => results.filter(Boolean).length)).toEqual([
    4, 4, 4,
  ]);
  expect(
    await db.prepare('SELECT sum(requests) AS n FROM r10br2_slots').first('n'),
  ).toBe(12);
  await expect(
    db
      .prepare('INSERT INTO r10br2_slots (ordinal,scheduled_at) VALUES (?,?)')
      .bind(4, now)
      .run(),
  ).rejects.toThrow();
});

it('skips off-clock, wrong Cron, expired, unbound, and persistently stopped schedules', async () => {
  const collect = vi.fn(async () => {});
  const worker = createTrialWorker(collect, () => now);
  await run(worker, event(first, '* * * * *'));
  await run(worker, event(first + 1));
  await run(worker, event(first + step));
  await run(worker, event(), null);
  now += 5 * 60_000;
  await run(worker);
  await db.prepare('UPDATE r10br2_control SET stopped=1 WHERE id=1').run();
  now = first + step;
  await run(worker, event(now));
  expect(collect).not.toHaveBeenCalled();
});

it('does not reopen a claimed slot on failure and fences reserves after a stop or deadline', async () => {
  const crashed = createTrialWorker(
    async ({ reserveRequest }) => {
      expect(await reserveRequest()).toBe(true);
      throw new Error('synthetic failure');
    },
    () => now,
  );
  await expect(run(crashed)).rejects.toThrow('synthetic failure');
  await run(crashed);
  expect(
    await db
      .prepare('SELECT requests FROM r10br2_slots WHERE ordinal=1')
      .first('requests'),
  ).toBe(1);
  const worker = createTrialWorker(
    async ({ reserveRequest }) => {
      if (now === first + step) {
        now += 30_000;
        expect(await reserveRequest()).toBe(false);
        return;
      }
      await db.prepare('UPDATE r10br2_control SET stopped=1 WHERE id=1').run();
      expect(await reserveRequest()).toBe(false);
    },
    () => now,
  );
  now = first + step;
  await run(worker, event(now));
  now = first + 2 * step;
  await run(worker, event(now));
  expect(
    await db.prepare('SELECT sum(requests) AS n FROM r10br2_slots').first('n'),
  ).toBe(1);
});

it('runs the existing local Profile B and signed intake under the separate trial budget', async () => {
  const snapshot = { source: fixtureSource, approval: fixtureApproval };
  const { sourceId, lane, kind } = officialRssScope;
  await db
    .prepare(
      'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
    )
    .bind(
      sourceId,
      lane,
      await approvalFingerprint(snapshot),
      Date.parse(fixtureApproval.expiresAt),
      'https://example.org',
      JSON.stringify(fixtureApproval.scopePaths),
      kind,
    )
    .run();
  const work = createTrialWorker(
    async ({ db, slot, signal, reserveRequest }) => {
      const transport = officialHttpsRehearsal(sourceId, {
        mode: 'isolated-fixture',
        resolve: async () => sameDns,
        async fetch(request) {
          if (!(await reserveRequest())) throw new Error('request bound');
          now += 1_050;
          return request.url.endsWith('/robots.txt')
            ? new Response(null, { status: 404 })
            : feedResponse();
        },
      });
      const trialStore = new IsolatedCollectionStore(db);
      const collector = new ScheduledCollector(
        trialStore,
        async () => snapshot,
        transport,
        () => now,
      );
      const metrics = {
        ...ZERO,
        plan: 'free',
        provenance: 'fixture',
        checkedAt: NOW,
        cronTriggers: 1,
        cpuP99Ms: 2,
        projectDatabaseBytes: 0,
        telemetryUnit: 'records',
      };
      const done = await rehearseCloudflareSlot(
        event(slot),
        { sourceId, lane, kind },
        { account: metrics },
        collector,
        now,
        signal,
      );
      expect(done.state).toBe('captured');
      const capture = await trialStore.capture(done.captureId, now);
      const key = await crypto.subtle.generateKey('Ed25519', false, [
        'sign',
        'verify',
      ]);
      const wire = await sealCapture(
        capture,
        'local-trial',
        key.privateKey,
        now,
      );
      const verification = new Map([
        [
          'local-trial',
          {
            key: key.publicKey,
            lane,
            notBefore: first,
            notAfter: first + workDuration,
          },
        ],
      ]);
      expect(
        await trialStore.receive(wire, verification, now, officialRssScope),
      ).toBe('accepted');
      expect(
        await trialStore.receive(wire, verification, now, officialRssScope),
      ).toBe('duplicate');
      const quarantine = await new ScienceQuarantine(db, () => now).consume(
        capture.id,
        {
          sourceId,
          kind,
          initialUrl: officialRssScope.url,
          profile: fixtureProfile,
        },
        metrics,
        signal,
      );
      expect(quarantine.state).toBe('quarantined');
    },
    () => now,
  );
  const workDuration = 30_000;
  await run(work);
  expect(await count('r02_inbox')).toBe(1);
  expect(await count('r03_item')).toBe(1);
  expect(
    await db
      .prepare('SELECT requests FROM r10br2_slots WHERE ordinal=1')
      .first('requests'),
  ).toBe(2);
}, 20_000);
