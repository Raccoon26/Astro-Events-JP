import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pinnedTransport } from '../scripts/pinned-transport.mjs';
import { publicIPv4 } from '../src/collection/policy';
import { CRON } from '../src/operations/policy';
import { rehearseCloudflareSlot } from '../src/unattended/cloudflare-rehearsal';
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
  pageResponse,
  sourceFixture,
} from './collection-fixtures';

const initial = Date.parse(NOW),
  period = 3 * 60 * 60_000;
const event = { sourceId: 'event-fixture', lane: 'events', kind: 'event' };
const science = {
  sourceId: 'science-fixture',
  lane: 'astronomy',
  kind: 'research',
};
let mf, db, receiverDb, store, receiver, key, keys, now, sources;
const signal = () => new AbortController().signal;
const metrics = (fields = {}) => ({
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
  ...fields,
});
const run = (adapter) =>
  new ScheduledCollector(
    store,
    async (id) => sources.get(id) ?? null,
    adapter,
    () => now,
  );
const ok = fixtureTransport((url) => {
  now += 1050;
  return url.pathname === '/robots.txt'
    ? new Response(null, { status: 404 })
    : pageResponse(undefined, 200, { ETag: '"fixture"' });
});
const qty = (db, table) =>
  db.prepare('SELECT COUNT(*) AS n FROM ' + table).first('n');
const context = async (target) => ({
  ...target,
  approval: await approvalFingerprint(sources.get(target.sourceId)),
});
beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("isolated")}}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['RUNNER', 'RECEIVER'],
    }),
  );
  db = await mf.getD1Database('RUNNER');
  receiverDb = await mf.getD1Database('RECEIVER');
  for (const d of [db, receiverDb])
    for (const sql of fixtureSchema) await d.prepare(sql).run();
  store = new IsolatedCollectionStore(db);
  receiver = new IsolatedCollectionStore(receiverDb);
  key = await crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
});
afterAll(async () => {
  await mf?.dispose();
});
beforeEach(async () => {
  now = initial;
  sources = new Map();
  keys = new Map([
    [
      'node-1',
      {
        key: key.publicKey,
        lane: 'events',
        notBefore: initial - 1000,
        notAfter: initial + 7 * 86400_000,
      },
    ],
  ]);
  for (const d of [db, receiverDb])
    await d.batch(
      ['r02_inbox', 'r02_outbox', 'r02_attempts', 'r02_grants'].map((t) =>
        d.prepare('DELETE FROM ' + t),
      ),
    );
  for (const target of [event, science]) {
    const source = { ...sourceFixture(), id: target.sourceId };
    const approval = { ...approvalFixture(source), scopePaths: ['/events'] };
    const approved = { source, approval };
    sources.set(source.id, approved);
    const fingerprint = await approvalFingerprint(approved);
    for (const d of [db, receiverDb])
      await d
        .prepare(
          'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
        )
        .bind(
          source.id,
          target.lane,
          fingerprint,
          Date.parse(approval.expiresAt),
          'https://example.jp',
          JSON.stringify(approval.scopePaths),
          target.kind,
        )
        .run();
  }
});
describe('isolated scheduled acquisition and intake', () => {
  it('recovers persisted content into a recreated adapter and accepts a replay only once', async () => {
    const outcome = await run(ok).tick(event, initial, metrics(), signal());
    expect(outcome).toMatchObject({ state: 'captured', requests: 2 });
    const restarted = new IsolatedCollectionStore(db);
    const entry = await restarted.capture(outcome.captureId, now);
    expect(entry).toMatchObject({ kind: 'event', sourceId: event.sourceId });
    const wire = await sealCapture(entry, 'node-1', key.privateKey, now);
    const receipts = await Promise.all([
      receiver.receive(wire, keys, now),
      receiver.receive(wire, keys, now),
    ]);
    expect(receipts.sort()).toEqual(['accepted', 'duplicate']);
    expect(await qty(receiverDb, 'r02_inbox')).toBe(1);
    const conflict = await sealCapture(
      { ...entry, content: 'different fixture' },
      'node-1',
      key.privateKey,
      now,
    );
    expect(await receiver.receive(conflict, keys, now)).toBe('conflict');
  });
  it('applies receiver approval, kind and path limits even to valid signatures', async () => {
    const result = await run(ok).tick(event, initial, metrics(), signal());
    const entry = await store.capture(result.captureId, now);
    const outside = await sealCapture(
      { ...entry, url: 'https://example.jp/unreviewed' },
      'node-1',
      key.privateKey,
      now,
    );
    expect(await receiver.receive(outside, keys, now)).toBe('scope-held');
    await receiverDb
      .prepare('UPDATE r02_grants SET revoked=1 WHERE source_id=?')
      .bind(event.sourceId)
      .run();
    expect(
      await receiver.receive(
        await sealCapture(entry, 'node-1', key.privateKey, now),
        keys,
        now,
      ),
    ).toBe('approval-held');
    expect(await qty(receiverDb, 'r02_inbox')).toBe(0);
    await db
      .prepare('UPDATE r02_grants SET revoked=1 WHERE source_id=?')
      .bind(event.sourceId)
      .run();
    expect(await store.capture(result.captureId, now)).toBeNull();
  });
  it('retains ETag state and suppresses unchanged documents on later slots', async () => {
    expect(
      await run(ok).tick(event, initial, metrics(), signal()),
    ).toMatchObject({ state: 'captured' });
    now = initial + period;
    const conditional = fixtureTransport((url, headers) => {
      now += 1050;
      if (url.pathname === '/robots.txt')
        return new Response(null, { status: 404 });
      expect(headers.get('if-none-match')).toBe('"fixture"');
      return new Response(null, { status: 304 });
    });
    expect(
      await run(conditional).tick(event, initial + period, metrics(), signal()),
    ).toMatchObject({ state: 'unchanged' });
    expect(await qty(db, 'r02_outbox')).toBe(1);
  });
  it('fences a concurrent claimant, then recovers after a simulated process exit', async () => {
    const scope = await context(event);
    const first = await Promise.all([
      store.claim(scope, now, initial, 1, metrics()),
      store.claim(scope, now, initial, 1, metrics()),
    ]);
    expect(first.filter((x) => x.state === 'claimed')).toHaveLength(1);
    now += 61_000;
    const recovered = await new IsolatedCollectionStore(db).claim(
      scope,
      now,
      initial,
      1,
      metrics(),
    );
    expect(recovered).toMatchObject({
      state: 'claimed',
      lease: { attempt: 2 },
    });
    expect(
      await store.active(first.find((x) => x.state === 'claimed').lease, now),
    ).toBe(false);
    now += 61_000;
    expect(await store.claim(scope, now, initial, 1, metrics())).toMatchObject({
      state: 'blocked',
      code: 'slot-held',
    });
  });
  it('rejects expired or unknown usage, cost pressure and missed delivery slots', async () => {
    const worker = run(ok);
    expect(await worker.tick(event, initial, null, signal())).toMatchObject({
      code: 'metrics-unavailable',
    });
    expect(
      await worker.tick(
        event,
        initial,
        metrics({ reads: 4_000_000 }),
        signal(),
      ),
    ).toMatchObject({ code: 'free-budget' });
    expect(
      await worker.tick(event, initial, metrics({ cpuP99Ms: 8 }), signal()),
    ).toMatchObject({ code: 'cpu-budget' });
    expect(
      await worker.tick(
        event,
        initial,
        metrics({ checkedAt: new Date(now - 20 * 60_000).toISOString() }),
        signal(),
      ),
    ).toMatchObject({ code: 'metrics-unavailable' });
    now += period;
    expect(
      await worker.tick(event, initial, metrics(), signal()),
    ).toMatchObject({ code: 'missed-slot' });
    expect(await qty(db, 'r02_attempts')).toBe(0);
    expect(
      await worker.tick(event, initial + period, metrics(), signal()),
    ).toMatchObject({ state: 'captured' });
  });
  it('keeps a recovered lane slot bound to its original source and approval', async () => {
    const original = await context(event);
    expect(
      await store.claim(original, now, initial, 1, metrics()),
    ).toMatchObject({ state: 'claimed' });
    now += 61_000;
    const other = 'other-event-fixture';
    await db
      .prepare(
        'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) SELECT ?,lane,fingerprint,deadline,origin,paths,kind FROM r02_grants WHERE source_id=?',
      )
      .bind(other, original.sourceId)
      .run();
    expect(
      await store.claim(
        { ...original, sourceId: other },
        now,
        initial,
        1,
        metrics(),
      ),
    ).toMatchObject({ code: 'claim-fenced' });
    const reapproved = { ...original, approval: 'b'.repeat(64) };
    await db
      .prepare('UPDATE r02_grants SET fingerprint=? WHERE source_id=?')
      .bind(reapproved.approval, reapproved.sourceId)
      .run();
    expect(
      await store.claim(reapproved, now, initial, 1, metrics()),
    ).toMatchObject({ code: 'claim-fenced' });
    expect(await qty(db, 'r02_attempts')).toBe(1);
    now = initial + period;
    expect(await store.claim(reapproved, now, now, 1, metrics())).toMatchObject(
      { state: 'claimed' },
    );
  });
  it('honors Retry-After across slots and keeps the event lane independent', async () => {
    const throttle = fixtureTransport((url) => {
      now += 1050;
      return url.pathname === '/robots.txt'
        ? new Response(null, { status: 404 })
        : new Response(null, {
            status: 429,
            headers: { 'Retry-After': '18000' },
          });
    });
    expect(
      await run(throttle).tick(science, initial, metrics(), signal()),
    ).toMatchObject({ state: 'failed', code: 'rate-limited' });
    expect(
      await run(ok).tick(event, initial, metrics(), signal()),
    ).toMatchObject({ state: 'captured' });
    now = initial + period;
    expect(await run(ok).tick(science, now, metrics(), signal())).toMatchObject(
      { state: 'blocked', code: 'claim-fenced' },
    );
  });
  it('leaves account headroom for event attempts before admitting astronomy', async () => {
    const nearCeiling = metrics({ reads: 3_179_999 });
    expect(
      await run(ok).tick(science, initial, nearCeiling, signal()),
    ).toMatchObject({ state: 'blocked', code: 'reserve-priority' });
    expect(
      await run(ok).tick(event, initial, nearCeiling, signal()),
    ).toMatchObject({ state: 'captured' });
  });
  it('fences a source revoked in flight before any document or checkpoint can leave', async () => {
    const calls = [];
    const disable = fixtureTransport(async () => {
      now += 1050;
      await db
        .prepare('UPDATE r02_grants SET revoked=1 WHERE source_id=?')
        .bind(event.sourceId)
        .run();
      return new Response(null, { status: 404 });
    }, calls);
    expect(
      await run(disable).tick(event, initial, metrics(), signal()),
    ).toMatchObject({ state: 'failed', code: 'policy-changed', requests: 1 });
    expect(calls).toHaveLength(1);
    expect(await qty(db, 'r02_outbox')).toBe(0);
  });
  it('stops at the layered request cap and refuses the production Node transport in fixture mode', async () => {
    const calls = [];
    const redirects = fixtureTransport((url) => {
      now += 1050;
      return url.pathname === '/robots.txt'
        ? new Response(null, { status: 404 })
        : new Response(null, {
            status: 302,
            headers: { Location: '/events?turn=' + calls.length },
          });
    }, calls);
    expect(
      await run(redirects).tick(event, initial, metrics(), signal()),
    ).toMatchObject({ state: 'failed', code: 'budget-exhausted', requests: 4 });
    const transport = pinnedTransport(publicIPv4, () => {
      throw Error('Must not resolve');
    });
    expect(
      await run(transport).tick(science, initial, metrics(), signal()),
    ).toMatchObject({ code: 'controlled-fixture-required' });
  });
});

describe('Cloudflare Free collection rehearsal', () => {
  const reset = Date.parse('2026-11-13T00:00:00Z');
  const withSlot = (target, account, controls = {}, options = {}) =>
    rehearseCloudflareSlot(
      { cron: CRON, scheduledTime: now, ...options },
      target,
      { account, ...controls },
      run(ok),
      now,
      signal(),
    );

  it.each(['workers', 'd1-reads', 'd1-writes', 'queues'])(
    'holds %s for the remainder of UTC day and resumes the current slot once',
    async (resource) => {
      now = reset - period;
      const exhausted = { dailyLimit: { resource, observedAt: now - 1 } };
      expect(await withSlot(event, metrics(), exhausted)).toEqual({
        state: 'blocked',
        code: 'daily-limit',
        resource,
        nextSlot: '2026-11-13T00:00:00.000Z',
      });
      expect(await qty(db, 'r02_attempts')).toBe(0);
      const yesterday = metrics();
      now = reset;
      expect(await withSlot(event, yesterday, exhausted)).toMatchObject({
        code: 'metrics-unavailable',
      });
      expect(
        await withSlot(event, metrics(), exhausted, {
          scheduledTime: reset - period,
        }),
      ).toMatchObject({ code: 'missed-slot' });
      const parallel = await Promise.all([
        withSlot(event, metrics(), exhausted),
        withSlot(event, metrics(), exhausted),
      ]);
      expect(parallel.map((outcome) => outcome.state).sort()).toEqual([
        'blocked',
        'captured',
      ]);
      expect(await qty(db, 'r02_attempts')).toBe(1);
      expect(await qty(db, 'r02_outbox')).toBe(1);
    },
  );

  it.each(['storage', 'cpu', 'memory', 'authentication', 'emergency-stop'])(
    'keeps the %s hold through midnight with fresh account evidence',
    async (hold) => {
      now = reset;
      expect(await withSlot(event, metrics(), { hold })).toEqual({
        state: 'blocked',
        code: hold,
      });
      expect(await qty(db, 'r02_attempts')).toBe(0);
    },
  );

  it('requires an aligned slot, the expected Cron, and a current fixture observation', async () => {
    now = reset;
    for (const evidence of [null, metrics({ provenance: 'cloudflare' })])
      expect(await withSlot(event, evidence)).toMatchObject({
        code: 'metrics-unavailable',
      });
    expect(
      await withSlot(science, metrics(), {}, { cron: '* * * * *' }),
    ).toMatchObject({ code: 'missed-slot' });
    expect(
      await withSlot(event, metrics(), {
        dailyLimit: { resource: 'workers', observedAt: now + 1 },
      }),
    ).toMatchObject({ code: 'metrics-unavailable' });
    expect(await qty(db, 'r02_attempts')).toBe(0);
  });
});
