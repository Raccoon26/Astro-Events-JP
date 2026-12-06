import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ScienceQuarantine,
  scienceFixtureSchema,
} from '../src/astronomy/ingestion/quarantine';
import { syntheticReferenceProfile } from '../src/astronomy/ingestion/sources';
import { sealCapture } from '../src/unattended/envelope';
import {
  approvalFingerprint,
  ScheduledCollector,
} from '../src/unattended/runner';
import {
  fixtureSchema,
  IsolatedCollectionStore,
} from '../src/unattended/store';
import {
  approvalFixture,
  fixtureTransport,
  NOW,
  sourceFixture,
} from './collection-fixtures';

const base = 'https://fixture.example.org/science';
const target = {
  sourceId: 'science-fixture',
  kind: 'news',
  initialUrl: base,
  profile: syntheticReferenceProfile,
};
const initial = Date.parse(NOW);
const approval = 'a'.repeat(64);
const signal = () => new AbortController().signal;
const metrics = (extra = {}) => ({
  checkedAt: new Date(now).toISOString(),
  plan: 'free',
  provenance: 'fixture',
  cronTriggers: 0,
  cpuP99Ms: 2,
  projectDatabaseBytes: 0,
  telemetry: 0,
  telemetryUnit: 'records',
  requests: 0,
  reads: 0,
  writes: 0,
  databaseBytes: 0,
  ...extra,
});
const sample = (changes = {}) => ({
  key: 'source-item-1',
  url: base + '/item',
  title: '合成記録',
  detail: { occurredOn: null },
  ...changes,
});
const page = (entries = [sample()], next = null) =>
  JSON.stringify({ schemaVersion: 1, entries, next });
const store = () => new ScienceQuarantine(db, () => now);
const rows = () => db.prepare('SELECT * FROM r03_item').all();
const pages = () =>
  db.prepare('SELECT COUNT(*) AS total FROM r03_page').first('total');
let mf, db, intake, key, now;

async function receipt(id, content, options = {}) {
  const {
    lane = 'astronomy',
    kind = 'news',
    sourceId = target.sourceId,
    url = base,
    fingerprint = approval,
  } = options;
  const wire = await sealCapture(
    {
      id,
      content,
      lane,
      kind,
      sourceId,
      url,
      approval: fingerprint,
      fetchedAt: ++now,
      contentType: 'application/json',
    },
    'fixture-key',
    key.privateKey,
    now,
  );
  return intake.receive(
    wire,
    new Map([
      [
        'fixture-key',
        {
          key: key.publicKey,
          lane,
          notBefore: initial - 1000,
          notAfter: initial + 60_000,
        },
      ],
    ]),
    now,
  );
}
const consume = (id, evidence = metrics(), workSignal = signal()) =>
  store().consume(id, target, evidence, workSignal);

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("simulation")}}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['FIXTURE'],
    }),
  );
  db = await mf.getD1Database('FIXTURE');
  for (const sql of [...fixtureSchema, ...scienceFixtureSchema])
    await db.prepare(sql).run();
  intake = new IsolatedCollectionStore(db);
  key = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
});
beforeEach(async () => {
  now = initial;
  // Test-owned schema. No application DB is bound to this runtime.
  for (const table of [
    'r03_item',
    'r03_page',
    'r03_attempt',
    'r03_state',
    'r02_inbox',
    'r02_outbox',
    'r02_attempts',
    'r02_grants',
  ])
    await db.prepare('DELETE FROM ' + table).run();
  for (const [sourceId, lane, kind] of [
    [target.sourceId, 'astronomy', 'news'],
    ['event-fixture', 'events', 'event'],
  ])
    await db
      .prepare(
        'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
      )
      .bind(
        sourceId,
        lane,
        approval,
        initial + 60_000,
        'https://fixture.example.org',
        '["/science"]',
        kind,
      )
      .run();
});
afterAll(async () => {
  await mf?.dispose();
});

describe('signed astronomy intake in isolated workerd D1', () => {
  it('atomically persists a cursor, resumes after reconstruction and deduplicates receipts and entries', async () => {
    const next = base + '?page=2';
    expect(await receipt('first', page([sample(), sample()], next))).toEqual(
      'accepted',
    );
    expect(await consume('first')).toMatchObject({
      state: 'quarantined',
      changed: 1,
      nextUrl: next,
    });
    expect(await consume('first')).toEqual({ state: 'duplicate' });
    expect(await receipt('second', page(), { url: next })).toEqual('accepted');
    expect(await consume('second')).toMatchObject({
      state: 'quarantined',
      unchanged: 1,
      nextUrl: null,
    });
    expect((await rows()).results).toHaveLength(1);
    expect(await pages()).toBe(2);
  });
  it('continues only on an expected cursor and halts a runaway pagination series', async () => {
    expect(
      await receipt('unexpected', page(), { url: base + '?page=2' }),
    ).toEqual('accepted');
    expect(await consume('unexpected')).toMatchObject({
      code: 'checkpoint-conflict',
    });
    for (let n = 1; n <= 6; n++) {
      const url = n === 1 ? base : base + '?page=' + n;
      expect(
        await receipt('page' + n, page([], base + '?page=' + (n + 1)), { url }),
      ).toEqual('accepted');
      expect(await consume('page' + n)).toMatchObject({
        state: 'quarantined',
        capped: n === 6,
      });
    }
    expect(await receipt('exhausted', page())).toEqual('accepted');
    expect(await consume('exhausted')).toMatchObject({
      code: 'budget-exhausted',
    });
  });
  it('tracks content changes and explicit corrections with a preceding fingerprint', async () => {
    expect(await receipt('before', page())).toEqual('accepted');
    await consume('before');
    const [old] = (await rows()).results;
    expect(
      await receipt(
        'after',
        page([
          sample({
            correction: 'Official fixture correction',
            title: '訂正済み合成記録',
          }),
        ]),
      ),
    ).toEqual('accepted');
    expect(await consume('after')).toMatchObject({
      state: 'quarantined',
      changed: 1,
    });
    const [updated] = (await rows()).results;
    expect(updated.previous_fingerprint).toEqual(old.fingerprint);
    expect(updated.fingerprint).not.toEqual(old.fingerprint);
    expect(JSON.parse(updated.body)).toMatchObject({
      captureId: 'after',
      change: 'correction',
      parserVersion: 'dev-r03-1',
    });
  });
  it('cannot parse a previous approval after revocation', async () => {
    expect(await receipt('about-to-revoke', page())).toBe('accepted');
    await db
      .prepare("UPDATE r02_grants SET revoked=1 WHERE lane='astronomy'")
      .run();
    expect(await consume('about-to-revoke')).toMatchObject({
      code: 'approval-held',
    });
    expect(await pages()).toBe(0);
  });
  it('rechecks current authorization atomically with the final write', async () => {
    expect(await receipt('commit-revoked', page())).toBe('accepted');
    const racingDb = {
      prepare: db.prepare.bind(db),
      async batch(statements) {
        await db
          .prepare("UPDATE r02_grants SET revoked=1 WHERE lane='astronomy'")
          .run();
        return db.batch(statements);
      },
    };
    const result = await new ScienceQuarantine(racingDb, () => now).consume(
      'commit-revoked',
      target,
      metrics(),
      signal(),
    );
    expect(result).toMatchObject({ code: 'checkpoint-conflict' });
    expect(await pages()).toBe(0);
    expect((await rows()).results).toHaveLength(0);
  });
  it('refreshes source evidence with the new grant without recording a content change', async () => {
    expect(await receipt('old-grant', page())).toBe('accepted');
    await consume('old-grant');
    const nextFingerprint = 'c'.repeat(64);
    await db
      .prepare("UPDATE r02_grants SET fingerprint=? WHERE lane='astronomy'")
      .bind(nextFingerprint)
      .run();
    expect(
      await receipt('new-grant', page(), { fingerprint: nextFingerprint }),
    ).toBe('accepted');
    expect(await consume('new-grant')).toMatchObject({
      state: 'quarantined',
      changed: 0,
      unchanged: 1,
    });
    const [item] = (await rows()).results;
    expect(JSON.parse(item.body)).toMatchObject({
      change: 'refresh',
      approval: nextFingerprint,
      captureId: 'new-grant',
    });
  });
  it('allows one commit when the same receipt is consumed concurrently', async () => {
    expect(await receipt('concurrent', page())).toBe('accepted');
    const results = await Promise.all([
      consume('concurrent'),
      consume('concurrent'),
    ]);
    expect(
      results.filter((result) => result.state === 'quarantined'),
    ).toHaveLength(1);
    expect(await pages()).toBe(1);
    expect((await rows()).results).toHaveLength(1);
  });
  it('does not advance after conflicting duplicate entries or an invalid schema', async () => {
    expect(
      await receipt('mismatch', page([sample(), sample({ title: '相違' })])),
    ).toBe('accepted');
    expect(await consume('mismatch')).toMatchObject({
      code: 'duplicate-conflict',
    });
    expect(await receipt('changed-schema', '{"schemaVersion":8}')).toBe(
      'accepted',
    );
    expect(await consume('changed-schema')).toMatchObject({
      code: 'parse-error',
    });
    expect(await pages()).toBe(0);
    expect(await receipt('recovered', page())).toBe('accepted');
    expect(await consume('recovered')).toMatchObject({ state: 'quarantined' });
  });
  it('keeps event receipts separate when science decoding fails', async () => {
    expect(
      await receipt('event-only', page(), {
        lane: 'events',
        kind: 'event',
        sourceId: 'event-fixture',
      }),
    ).toBe('accepted');
    expect(await receipt('bad-science', page([sample({ title: null })]))).toBe(
      'accepted',
    );
    expect(await consume('bad-science')).toMatchObject({ code: 'parse-error' });
    expect(await consume('event-only')).toMatchObject({ code: 'no-receipt' });
    expect(
      await db
        .prepare("SELECT COUNT(*) AS n FROM r02_inbox WHERE lane='events'")
        .first('n'),
    ).toBe(1);
    expect(await pages()).toBe(0);
  });
  it('holds missing usage, cancellation and insufficient event-lane reserve', async () => {
    expect(await receipt('budget', page())).toBe('accepted');
    expect(await consume('budget', null)).toMatchObject({
      code: 'metrics-unavailable',
    });
    expect(
      await consume('budget', metrics(), AbortSignal.abort()),
    ).toMatchObject({ code: 'aborted' });
    expect(
      await consume('budget', metrics({ requests: 99_990 })),
    ).toMatchObject({ state: 'held' });
    expect(await pages()).toBe(0);
    expect(await consume('budget')).toMatchObject({ state: 'quarantined' });
  });
  it('holds damaged evidence and keeps the checkpoint empty', async () => {
    expect(await receipt('damage', page())).toBe('accepted');
    await db
      .prepare("UPDATE r02_inbox SET body_hash=? WHERE id='damage'")
      .bind('b'.repeat(64))
      .run();
    expect(await consume('damage')).toMatchObject({ code: 'no-receipt' });
    expect(await pages()).toBe(0);
  });
  it('rolls back the page and cursor if its candidate cannot be written', async () => {
    expect(await receipt('rollback', page())).toBe('accepted');
    await db
      .prepare(
        "CREATE TRIGGER fixture_failure BEFORE INSERT ON r03_item BEGIN SELECT RAISE(ABORT,'fixture'); END",
      )
      .run();
    try {
      await expect(consume('rollback')).rejects.toThrow();
      expect(await pages()).toBe(0);
      expect((await rows()).results).toHaveLength(0);
      expect(
        await db.prepare('SELECT COUNT(*) AS n FROM r03_state').first('n'),
      ).toBe(0);
    } finally {
      await db.prepare('DROP TRIGGER fixture_failure').run();
    }
    expect(await consume('rollback')).toMatchObject({
      code: 'checkpoint-conflict',
    });
    now += 30_001;
    expect(await consume('rollback')).toMatchObject({ state: 'quarantined' });
  });
  it('charges deterministic failures and never reparses the same rejected receipt', async () => {
    expect(await receipt('invalid', '{"schemaVersion":2}')).toBe('accepted');
    expect(await consume('invalid')).toMatchObject({ code: 'parse-error' });
    now += 30_001;
    expect(await consume('invalid')).toMatchObject({
      code: 'checkpoint-conflict',
    });
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r03_attempt').first('n'),
    ).toBe(1);
    expect(await pages()).toBe(0);
  });

  it('collects a synthetic RSS response through the R02 scheduler and signed handoff', async () => {
    const source = {
      ...sourceFixture('rss'),
      id: target.sourceId,
      officialUrl: base,
      allowedHosts: ['fixture.example.org'],
      minIntervalSeconds: 3600,
    };
    const approved = {
      source,
      approval: { ...approvalFixture(source), scopePaths: ['/science'] },
    };
    await db
      .prepare("UPDATE r02_grants SET fingerprint=? WHERE lane='astronomy'")
      .bind(await approvalFingerprint(approved))
      .run();
    const calls = [];
    const transport = fixtureTransport((url) => {
      now += 1050;
      return url.pathname === '/robots.txt'
        ? new Response(null, { status: 404 })
        : new Response(
            '<rss version="2.0"><channel><item><title>合成観測</title><link>' +
              base +
              '/item</link></item></channel></rss>',
            {
              headers: {
                'Content-Type': 'application/rss+xml',
                ETag: '"fixture"',
              },
            },
          );
    }, calls);
    const runner = new ScheduledCollector(
      intake,
      async () => approved,
      transport,
      () => now,
    );
    const outcome = await runner.tick(
      { sourceId: target.sourceId, kind: target.kind, lane: 'astronomy' },
      initial,
      metrics(),
      signal(),
    );
    expect(outcome).toMatchObject({ state: 'captured', requests: 2 });
    const capture = await intake.capture(outcome.captureId, now);
    const wire = await sealCapture(capture, 'fixture-key', key.privateKey, now);
    const keys = new Map([
      [
        'fixture-key',
        {
          key: key.publicKey,
          lane: 'astronomy',
          notBefore: initial - 1000,
          notAfter: initial + 60_000,
        },
      ],
    ]);
    expect(await intake.receive(wire, keys, now)).toBe('accepted');
    expect(
      await store().consume(
        capture.id,
        {
          ...target,
          profile: { ...syntheticReferenceProfile, adapter: 'rss' },
        },
        metrics(),
        signal(),
      ),
    ).toMatchObject({ state: 'quarantined', changed: 1 });
    expect(calls).toEqual(['https://fixture.example.org/robots.txt', base]);
    expect((await rows()).results).toHaveLength(1);
  });
});
