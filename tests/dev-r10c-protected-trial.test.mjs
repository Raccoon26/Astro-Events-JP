import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trialHostname } from '../src/unattended/trial-transport';
import {
  initializeCampaign,
  stopCampaign,
  supervisorMeterSchema,
  usageReceiptSchema,
} from '../trials/r10c/campaign';
import { prepareCloseoutProbe } from '../trials/r10c/closeout-probe';
import {
  shutdownStagedTrial,
  shutdownStoppedTrial,
} from '../trials/r10c/control-plane';
import {
  archiveStoppedTrial,
  dispatchProtectedSlot,
  initializeProtectedTrial,
  protectedFixture,
  protectedTrialConsumer,
  sealClosedCampaign,
} from '../trials/r10c/protected-trial';
import {
  superviseProtectedPilot,
  wakeProtectedTrial,
} from '../trials/r10c/protected-wake';
import { DeferredSlot } from '../trials/r10c/slot-recovery';
import {
  installSchedule,
  supervisorTicks,
} from '../trials/r10c/staged-schedule';
import { superviseStagedTick } from '../trials/r10c/staged-supervisor';
import { resolveTrialTick, structuralOffsets } from '../trials/r10c/timing';

const start = Date.parse('2026-12-11T00:00:00Z');
const slots = [0, 1, 2].map((i) => ({
  at: start + i * 180_000,
  variant: 'r10c',
}));
const manifest = {
  opensAt: start,
  expiresAt: start + 720_000,
  closeoutAt: start + 540_000,
  builds: { br6: 'a'.repeat(64), r10c: 'b'.repeat(64) },
  slots,
};
const usage = (measuredAt) => ({
  measuredAt,
  plan: 'free',
  cron: 2,
  queueBacklog: 0,
  accountDbBytes: 1000,
  projectDbBytes: 1000,
  trialDbBytes: 1000,
  requests: 1,
  reads: 2,
  writes: 3,
  queueOps: 0,
  telemetryBytes: 100,
});
const robotsRequest = () =>
  new Request('https://' + trialHostname + '/robots.txt');
let runtime;
let db;
let time;

beforeEach(async () => {
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      host: '127.0.0.1',
      port: 0,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['TRIAL'],
    }),
  );
  db = await runtime.getD1Database('TRIAL');
  time = start;
  await initializeProtectedTrial(db, manifest);
  await db
    .prepare('UPDATE r10c_campaign_control SET stopped=0 WHERE id=1')
    .run();
});

afterEach(async () => {
  await runtime.dispose();
});

const clock = () => time;
const dispatch = (queue, account = usage(time)) =>
  dispatchProtectedSlot(db, queue, time, account, clock);
const stopped = (table) =>
  db.prepare('SELECT stopped FROM ' + table).first('stopped');

async function harness(
  resolve = async () => ({ a: ['1.1.1.1'], aaaa: ['2606:4700::1'] }),
) {
  const pending = [];
  const pair = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  const key = async (type, key) =>
    Buffer.from(await crypto.subtle.exportKey(type, key)).toString('base64');
  const env = {
    ENDPOINT_HOST: trialHostname,
    TRIAL_DB: db,
    TRIAL_QUEUE: {
      send: vi.fn(async (message) => {
        pending.push(message);
      }),
    },
    TRIAL_SIGNING_KEY: await key('pkcs8', pair.privateKey),
    TRIAL_VERIFY_KEY: await key('raw', pair.publicKey),
  };
  const serve = protectedFixture(clock);
  const fetch = vi.fn((request) => serve(request, env));
  const consume = protectedTrialConsumer(
    { resolve: vi.fn(resolve), fetch },
    clock,
  );
  return {
    env,
    pending,
    fetch,
    serve,
    deliver: (body) => consume({ messages: [{ body }] }, env, {}),
  };
}

it('runs all four messages and serves each fixture path once after the last eligible start', async () => {
  const { env, pending, fetch, deliver, serve } = await harness();
  expect((await serve(robotsRequest(), env)).status).toBe(404);
  time += 120_000;
  const late = () =>
    dispatchProtectedSlot(db, env.TRIAL_QUEUE, start, usage(time), clock);
  const results = await Promise.all([late(), late()]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(
    await db.prepare('SELECT deadline FROM r10br5_stage').first('deadline'),
  ).toBe(time + 30_000);
  for (const phase of [0, 2, 4, 6]) {
    time += 1100;
    const next = pending.shift();
    expect(next.phase).toBe(phase);
    await Promise.all([deliver(next), deliver(next)]);
  }
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(4);
  expect(pending).toHaveLength(0);
  expect((await serve(robotsRequest(), env)).status).toBe(404);
  expect(
    await db.prepare('SELECT result FROM r10br4_result').first('result'),
  ).toBe('signed-quarantine');
  expect(
    await db
      .prepare('SELECT COUNT(*) FROM r10c_fixture_receipts')
      .first('COUNT(*)'),
  ).toBe(2);
});

it('checks the phase after each write and reaches RSS with three processor D1 round trips', async () => {
  const { env, pending, deliver } = await harness();
  await dispatch(env.TRIAL_QUEUE);
  const batches = vi.fn((statements) => db.batch(statements));
  const prepared = vi.fn((sql) => db.prepare(sql));
  env.TRIAL_DB = { batch: batches, prepare: prepared };
  await deliver(pending.shift());
  expect(pending.map((message) => message.phase)).toEqual([2]);
  expect(batches.mock.calls.map(([statements]) => statements.length)).toEqual([
    2, 2,
  ]);
  // Five processor statements plus the fixture receipt in its own invocation.
  expect(prepared).toHaveBeenCalledTimes(6);
});

it.each([1, 2])(
  'suppresses external effects when a stop fires inside phase %i',
  async (phase) => {
    const resolve = vi.fn(async () => ({ a: ['1.1.1.1'], aaaa: [] }));
    const { env, pending, deliver, fetch } = await harness(resolve);
    await dispatch(env.TRIAL_QUEUE);
    await db
      .prepare(`CREATE TRIGGER halt_on_transition AFTER UPDATE ON r10br5_stage
    WHEN NEW.phase=${phase} BEGIN UPDATE r10c_campaign_control SET stopped=1, stopped_at=1; END`)
      .run();
    await deliver(pending.shift());
    expect(resolve).toHaveBeenCalledTimes(phase - 1);
    expect(fetch).toHaveBeenCalledTimes(phase - 1);
    expect(pending).toHaveLength(0);
    expect(await stopped('r10br2_control')).toBe(1);
  },
);

it('requires both the policy receipt and the exact approved robots response before RSS', async () => {
  const { env, pending, deliver, fetch } = await harness();
  await dispatch(env.TRIAL_QUEUE);
  const message = pending.shift();
  const response = await import('../src/unattended/trial-endpoint');
  fetch.mockResolvedValueOnce(new Response(response.trialRobots));
  await deliver(message);
  expect(pending).toHaveLength(0);
  expect(
    await db.prepare('SELECT phase FROM r10br5_stage').first('phase'),
  ).toBe(1);
});

it('rejects altered robots even with an authentic fixture receipt', async () => {
  const { env, pending, deliver, fetch, serve } = await harness();
  await dispatch(env.TRIAL_QUEUE);
  fetch.mockImplementationOnce(async (request) => {
    expect((await serve(request, env)).status).toBe(200);
    return new Response('User-agent: *\nAllow: /');
  });
  await deliver(pending.shift());
  expect(pending).toHaveLength(0);
  expect(
    await db.prepare('SELECT result FROM r10br4_result').first('result'),
  ).toBe('robots-denied');
});

it('blocks the first DNS and HTTPS effects after 30 seconds from a delayed claim', async () => {
  const resolve = vi.fn(async () => ({ a: ['1.1.1.1'], aaaa: [] }));
  const { env, pending, fetch, deliver } = await harness(resolve);
  time += 92_000;
  expect(
    await dispatchProtectedSlot(db, env.TRIAL_QUEUE, start, usage(time), clock),
  ).toBe(true);
  time += 30_000;
  await deliver(pending.shift());
  expect(resolve).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(1);
});

it('archives a verified terminal run and provisions distinct stopped controls', async () => {
  await expect(archiveStoppedTrial(db, start)).rejects.toThrow(
    'ARCHIVE_TRIAL_NOT_CLOSED',
  );
  await stopCampaign(db, time);
  await db
    .prepare(
      'UPDATE r10c_campaign_control SET shutdown_verified_at=? WHERE id=1',
    )
    .bind(time)
    .run();
  await archiveStoppedTrial(db, start);
  const delta = 86_400_000;
  await initializeProtectedTrial(
    db,
    {
      ...manifest,
      opensAt: start + delta,
      expiresAt: manifest.expiresAt + delta,
      closeoutAt: manifest.closeoutAt + delta,
      slots: slots.map((slot) => ({ ...slot, at: slot.at + delta })),
    },
    start,
  );
  expect(await stopped('r10c_campaign_control')).toBe(1);
  expect(await stopped(`archive_${start}_r10c_campaign_control`)).toBe(1);
  expect(
    await db
      .prepare(
        `SELECT count(*) AS slots FROM archive_${start}_r10c_campaign_slots`,
      )
      .first('slots'),
  ).toBe(3);
});

it('deducts previously claimed pilot slots even when their quarantine did not settle', async () => {
  await db
    .prepare('UPDATE r10c_campaign_slots SET claimed_at=? WHERE ordinal=1')
    .bind(start)
    .run();
  await stopCampaign(db, time);
  await db
    .prepare('UPDATE r10c_campaign_control SET shutdown_verified_at=?')
    .bind(start)
    .run();
  await archiveStoppedTrial(db, start);
  const opensAt = start + 86_400_000;
  const next = {
    ...manifest,
    opensAt,
    expiresAt: opensAt + 60 * 60_000,
    closeoutAt: opensAt + 45 * 60_000,
    slots: [3, 18].map((min) => ({
      at: opensAt + min * 60_000,
      variant: 'r10c',
    })),
  };
  await expect(initializeProtectedTrial(db, next, [start])).rejects.toThrow(
    'PILOT_COLLECTION_COUNT_MISMATCH',
  );
  await initializeProtectedTrial(db, { ...next, priorPilotCollections: 1 }, [
    start,
  ]);
  expect(
    await db
      .prepare('SELECT count(*) AS n FROM r10c_campaign_slots')
      .first('n'),
  ).toBe(2);
  expect(
    await db
      .prepare('SELECT count(*) AS n FROM r10c_supervisor_meter')
      .first('n'),
  ).toBe(0);
});

it('allows three staged personal pilot slots after two archived claims', async () => {
  await db
    .prepare('UPDATE r10c_campaign_slots SET claimed_at=at WHERE ordinal<=2')
    .run();
  await stopCampaign(db, time);
  await db
    .prepare('UPDATE r10c_campaign_control SET shutdown_verified_at=?')
    .bind(start)
    .run();
  await archiveStoppedTrial(db, start);
  const opensAt = start + 86_400_000;
  const at = [3, 18, 33].map((min) => opensAt + min * 60_000);
  const closeoutAt = opensAt + 45 * 60_000;
  const expiresAt = opensAt + 48 * 60_000;
  const next = {
    ...manifest,
    opensAt,
    expiresAt,
    closeoutAt,
    slots: at.map((at) => ({ at, variant: 'r10c' })),
    personalPilot: true,
    priorPilotCollections: 2,
  };
  const stagedCrons = Object.fromEntries(
    supervisorTicks(at, opensAt, closeoutAt, expiresAt).map(({ at }) => [
      at,
      '3 * * * *',
    ]),
  );
  await expect(initializeProtectedTrial(db, next, start)).rejects.toThrow(
    'PERSONAL_PILOT_SCHEDULE_REQUIRED',
  );
  await expect(
    initializeProtectedTrial(
      db,
      { ...next, stagedCrons, priorPilotCollections: 1 },
      start,
    ),
  ).rejects.toThrow('PILOT_COLLECTION_COUNT_MISMATCH');
  await initializeProtectedTrial(db, { ...next, stagedCrons }, start);
  expect(await stopped('r10c_campaign_control')).toBe(1);
  expect(
    await db
      .prepare('SELECT count(*) AS n FROM r10c_supervisor_ticks')
      .first('n'),
  ).toBe(13);
});

it('rejects personal schedules that would exceed ten cumulative pilot claims', async () => {
  await expect(
    initializeCampaign(db, {
      ...manifest,
      personalPilot: true,
      priorPilotCollections: 8,
    }),
  ).rejects.toThrow('INVALID_CAMPAIGN_MANIFEST');
});

it.each([false, true])(
  'preserves isolated profiling tables and requires verified closure before rotation (staged=%s)',
  async (staged) => {
    const measured = start + 60_000;
    const prefix = `r10c_cpu_${measured}_`;
    const inventory = [
      'r10c_campaign_slots',
      'r10c_supervisor_meter',
      'r10br2_control',
      'r10br2_slots',
      'r10br4_arm',
      'r10br4_result',
      'r10br4_quarantine',
      'r10br5_stage',
      ...(staged ? ['r10c_supervisor_ticks', 'r10c_fixture_receipts'] : []),
    ];
    await db.batch([
      ...inventory.map((table) =>
        db.prepare(`CREATE TABLE ${prefix}${table}(id INTEGER)`),
      ),
      db.prepare(`CREATE TABLE ${prefix}r10c_campaign_control (
      id INTEGER, opens_at INTEGER, stopped INTEGER, stopped_at INTEGER, shutdown_verified_at INTEGER
    )`),
      db
        .prepare(
          `INSERT INTO ${prefix}r10c_campaign_control VALUES(1,?,1,?,NULL)`,
        )
        .bind(measured, measured),
    ]);
    await stopCampaign(db, time);
    await db
      .prepare('UPDATE r10c_campaign_control SET shutdown_verified_at=?')
      .bind(start)
      .run();
    await expect(
      archiveStoppedTrial(db, start, [], [measured]),
    ).rejects.toThrow('DIAGNOSTIC_NOT_CLOSED');
    await db
      .prepare(
        `UPDATE ${prefix}r10c_campaign_control SET shutdown_verified_at=?`,
      )
      .bind(measured)
      .run();
    await archiveStoppedTrial(db, start, [], [measured]);
    expect(
      await db
        .prepare(`SELECT stopped FROM ${prefix}r10c_campaign_control`)
        .first('stopped'),
    ).toBe(1);
  },
);

it('persists terminal state, rejects all residual effects and ignores a stale enable', async () => {
  const { env, pending, fetch, deliver, serve } = await harness();
  await dispatch(env.TRIAL_QUEUE);
  const message = pending.shift();
  await stopCampaign(db, time);
  await db
    .prepare('UPDATE r10c_campaign_control SET stopped=0 WHERE id=1')
    .run();
  await deliver(message);
  expect(await stopped('r10br2_control')).toBe(1);
  expect((await serve(robotsRequest(), env)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
  expect(env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(1);
  time += 60_000;
  expect(await dispatch(env.TRIAL_QUEUE)).toBe(false);
});

it('cuts off HTTPS, quarantine and the next delivery when stop races with DNS', async () => {
  const { env, pending, fetch, deliver } = await harness(async () => {
    await stopCampaign(db, time);
    return { a: ['1.1.1.1'], aaaa: [] };
  });
  await dispatch(env.TRIAL_QUEUE);
  await deliver(pending.shift());
  expect(fetch).not.toHaveBeenCalled();
  expect(pending).toHaveLength(0);
  expect(
    await db.prepare('SELECT result FROM r10br4_result').first(),
  ).toBeNull();
});

it('seals expired work and terminally blocks a due slot with unknown usage', async () => {
  const { env, pending } = await harness();
  expect(
    await dispatch(env.TRIAL_QUEUE, {
      ...usage(time),
      telemetryBytes: undefined,
    }),
  ).toBe(false);
  expect(await stopped('r10c_campaign_control')).toBe(1);
  expect(pending).toHaveLength(0);
  expect(await dispatch(env.TRIAL_QUEUE)).toBe(false);
  time = manifest.expiresAt;
  expect(await sealClosedCampaign(db, time)).toBe(false);
});

it('closes at approval expiry after a restart and never dispatches an old message', async () => {
  const { env, pending, fetch, deliver } = await harness();
  expect(await dispatch(env.TRIAL_QUEUE)).toBe(true);
  time = manifest.expiresAt;
  await deliver(pending.shift());
  expect(fetch).not.toHaveBeenCalled();
  expect(await sealClosedCampaign(db, time)).toBe(true);
  expect(await stopped('r10br2_control')).toBe(1);
});

it('stops both controls when the first authorized queue delivery is uncertain', async () => {
  const { env } = await harness();
  env.TRIAL_QUEUE.send.mockRejectedValueOnce(Error('interrupted send'));
  expect(await dispatch(env.TRIAL_QUEUE)).toBe(false);
  expect(await stopped('r10br2_control')).toBe(1);
  expect(await stopped('r10c_campaign_control')).toBe(1);
  expect(await dispatch(env.TRIAL_QUEUE)).toBe(false);
  expect(env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(1);
});

const version = 'a0b1c2d3-e4f5-1234-5678-deadbeef1234';
const scriptVersions = {
  'astro-r10br2-trial': version,
  'astro-r10br5-processor': version,
  'astro-r10br2-fixture': version,
};
const officialRows = (slotStart, claimOffset = 0) =>
  [
    ['astro-r10br2-trial', 'cron', 0],
    ['astro-r10br5-processor', 'queue', 1],
    ['astro-r10br5-processor', 'queue', 2],
    ['astro-r10br5-processor', 'queue', 3],
    ['astro-r10br5-processor', 'queue', 4],
    ['astro-r10br2-fixture', 'fetch', 1],
    ['astro-r10br2-fixture', 'fetch', 2],
  ].map(([scriptName, invocationType, offset]) => ({
    scriptName,
    invocationType,
    scriptVersion: version,
    timestamp: new Date(
      slotStart +
        offset * 1000 +
        (invocationType === 'cron'
          ? Math.max(0, claimOffset - 1000)
          : claimOffset),
    )
      .toISOString()
      .slice(0, 19)
      .replace('T', ' '),
    cpuTimeUs: 7900,
    startupCpuTimeUs: 1900,
    sampleInterval: 1,
    status: 'success',
  }));

async function supervisor(rowsAvailable) {
  const h = await harness();
  const rows = officialRows(start);
  const readAccount = vi.fn(async () => usage(time));
  const analytics = {
    query: vi.fn(async () =>
      rowsAvailable ? { rows: 7, data: rows } : { rows: 0, data: [] },
    ),
  };
  const wake = () =>
    wakeProtectedTrial(
      time,
      {
        db,
        queue: h.env.TRIAL_QUEUE,
        analytics,
        readAccount,
        versions: { br6: scriptVersions, r10c: scriptVersions },
      },
      clock,
    );

  expect((await Promise.all([wake(), wake()])).filter(Boolean)).toHaveLength(1);
  for (const _ of [0, 2, 4, 6]) {
    time += 1100;
    await h.deliver(h.pending.shift());
  }
  time = slots[1].at;
  return { wake, readAccount, analytics, pending: h.pending };
}

it('settles the previous signed D1 result using one complete provider reading before dispatch', async () => {
  const { wake, readAccount, analytics, pending } = await supervisor(true);
  expect((await Promise.all([wake(), wake()])).filter(Boolean)).toHaveLength(1);
  expect(readAccount).toHaveBeenCalledTimes(2);
  expect(analytics.query).toHaveBeenCalledTimes(1);
  expect(pending).toHaveLength(1);
  expect(pending[0].slot).toBe(slots[1].at);
});

it('blocks subsequent wakes permanently when official prior evidence is delayed', async () => {
  const { wake, readAccount, analytics, pending } = await supervisor(false);
  expect(await wake()).toBe(false);
  expect(await wake()).toBe(false);
  expect(await stopped('r10br2_control')).toBe(1);
  expect(analytics.query).toHaveBeenCalledTimes(1);
  expect(readAccount).toHaveBeenCalledTimes(1);
  expect(pending).toHaveLength(0);
});

const editorToken = 'a'.repeat(32);

async function staged({
  invalidControlAt = null,
  missing = false,
  split = false,
  meterProbe = false,
  duringControlQuery,
  rosterChanged = false,
  beforeReading,
} = {}) {
  const h = await harness();
  const stagedSlots = (
    split === 'structural'
      ? [30, 66, 102]
      : split === 'usage'
        ? [15, 36, 57]
        : split
          ? [6, 21, 36]
          : [3, 18, 33]
  ).map((minute) => start + minute * 60_000);
  const closeout =
    start +
    (split === 'structural' ? 108 : split === 'usage' ? 63 : split ? 42 : 39) *
      60_000;
  const expires = closeout + 180_000;
  for (const [i, at] of [...stagedSlots.entries()].reverse()) {
    await db
      .prepare('UPDATE r10c_campaign_slots SET at=? WHERE ordinal=?')
      .bind(at, i + 1)
      .run();
  }
  await db.prepare(supervisorMeterSchema).run();
  if (split === 'usage' || split === 'structural')
    await db.prepare(usageReceiptSchema).run();
  await db
    .prepare(
      'UPDATE r10c_campaign_control SET stopped=1,expires_at=?,closeout_at=?',
    )
    .bind(expires, closeout)
    .run();
  const ticks = supervisorTicks(stagedSlots, start, closeout, expires, split);
  const cron = 'approved-campaign-expression';
  const declared = Object.fromEntries(ticks.map(({ at }) => [at, cron]));
  await installSchedule(
    db,
    stagedSlots,
    start,
    closeout,
    expires,
    declared,
    split,
  );
  await db
    .prepare('UPDATE r10c_campaign_control SET stopped=0 WHERE id=1')
    .run();
  const readAccount = vi.fn(async () => usage(time));
  const readUsage = vi.fn(async (phase) => {
    const {
      requests,
      telemetryBytes,
      queueOps,
      queueBacklog,
      reads,
      writes,
      accountDbBytes,
      projectDbBytes,
      trialDbBytes,
    } = usage(time);
    if (phase === 'traffic')
      return { measuredAt: time, requests, telemetryBytes };
    if (phase === 'queue') return { measuredAt: time, queueOps, queueBacklog };
    if (phase === 'storage')
      return { measuredAt: time, accountDbBytes, projectDbBytes, trialDbBytes };
    return { measuredAt: time, reads, writes };
  });
  if (meterProbe) {
    await db.batch(
      [
        'CREATE TABLE r10c_meter_probe_control AS SELECT * FROM r10c_campaign_control',
        'CREATE TABLE r10c_meter_probe_slots(at INTEGER PRIMARY KEY, claimed_at INTEGER, supervised_at INTEGER)',
        'INSERT INTO r10c_meter_probe_slots SELECT at,claimed_at,supervised_at FROM r10c_campaign_slots',
        'CREATE TABLE r10c_meter_probe_ticks AS SELECT * FROM r10c_supervisor_ticks',
        supervisorMeterSchema
          .replace('r10c_supervisor_meter', 'r10c_meter_probe_receipts')
          .replace('r10c_campaign_slots', 'r10c_meter_probe_slots'),
        'UPDATE r10c_campaign_control SET stopped=1, stopped_at=opens_at',
      ].map((sql) => db.prepare(sql)),
    );
  }
  const readProfile = vi.fn(async () => ({
    plan: 'free',
    cron: 2,
    measuredAt: time,
  }));
  const readStructural = vi.fn(async (phase) => {
    beforeReading?.(phase, time);
    if (phase === 'plan') return { measuredAt: time, plan: 'free' };
    if (phase === 'roster' || phase === 'roster-check')
      return {
        measuredAt: time,
        roster:
          phase === 'roster-check' && rosterChanged
            ? ['alpha', 'gamma']
            : ['alpha', 'beta'],
      };
    if (phase === 'cron-a' || phase === 'cron-b')
      return { measuredAt: time, cron: 1, rosterKey: 'alpha,beta' };
    const row = await readUsage(phase);
    return phase === 'storage' ? { ...row, oldestAt: time - 600_000 } : row;
  });
  const shutdown = vi.fn(async () => 'verified');
  const query = vi.fn(async ({ query, params }) => {
    const scheduled = Date.parse(params.start);
    await duringControlQuery?.(query, scheduled);
    if (query.includes('LIMIT 6') || query.includes('LIMIT 10')) {
      const offsets = query.includes('LIMIT 10')
        ? [0, 3, 6, 9, 12, 15, 18, 21, 24]
        : [0, 3, 6, 9, 12];
      const data = offsets.map((min) => {
        const at = scheduled + min * 60_000;
        return {
          ...officialRows(at)[0],
          cpuTimeUs: at === invalidControlAt ? 10001 : 9000,
        };
      });
      return { rows: data.length, data };
    }
    if (!query.includes('LIMIT 2'))
      return { rows: 7, data: officialRows(scheduled) };
    if (missing) return { rows: 0, data: [] };
    return {
      rows: 1,
      data: [
        {
          ...officialRows(scheduled)[0],
          cpuTimeUs: scheduled === invalidControlAt ? 10001 : 10000,
        },
      ],
    };
  });
  const run = (at, eventDelay = 0, elapsed = eventDelay) => {
    time = at + elapsed;
    return superviseStagedTick(
      { cron, scheduledTime: at + eventDelay },
      start,
      {
        db,
        ...(meterProbe ? { meterProbe } : { queue: h.env.TRIAL_QUEUE }),
        analytics: { query },
        versions: { br6: scriptVersions, r10c: scriptVersions },
        ...(split === 'usage' ? { readUsage } : { readAccount }),
        ...(split === 'structural' ? { readStructural } : {}),
        ...(split ? { readProfile } : {}),
        shutdown,
      },
      clock,
    );
  };
  const finish = async () => {
    for (const _ of [0, 2, 4, 6]) {
      time += 1100;
      await h.deliver(h.pending.shift());
    }
  };
  return {
    h,
    run,
    finish,
    closeout,
    expires,
    stagedSlots,
    readAccount,
    readUsage,
    readProfile,
    shutdown,
  };
}

it.each([
  'complete',
  'missing-cron',
  'roster-changed',
  'high-verifier-cpu',
  'stale-storage',
  'future-storage',
  'permit-changed',
  'stop-during-check',
])(
  'fences the structural claim across the independent verifier and reservation (%s)',
  async (mode) => {
    const verification = start + 27 * 60_000;
    const missing = mode === 'missing-cron' || mode === 'roster-changed';
    const s = await staged({
      split: 'structural',
      rosterChanged: mode === 'roster-changed',
      invalidControlAt: mode === 'high-verifier-cpu' ? verification : null,
      duringControlQuery: async (query, scheduled) => {
        if (scheduled !== verification || !query.includes('LIMIT 2')) return;
        if (mode === 'permit-changed')
          await db
            .prepare("UPDATE r10c_supervisor_meter SET payload='{}'")
            .run();
        if (mode === 'stop-during-check')
          await db
            .prepare('UPDATE r10c_campaign_control SET stopped=1,stopped_at=?')
            .bind(time)
            .run();
      },
    });
    for (const min of [0, 3, 6, 9, 12, 15, 18, 21, 24]) {
      if (mode === 'missing-cron' && min === 3) continue;
      expect(await s.run(start + min * 60_000)).toBe('metered');
    }
    const transient = [
      'missing-cron',
      'high-verifier-cpu',
      'stale-storage',
    ].includes(mode);
    expect(await s.run(verification)).toBe(
      mode === 'missing-cron' ? 'deferred' : missing ? 'stopped' : 'verified',
    );
    expect(s.h.pending).toHaveLength(0);
    const [slot] = s.stagedSlots;
    if (mode === 'stale-storage' || mode === 'future-storage')
      await db
        .prepare(
          "UPDATE r10c_supervisor_meter SET payload=json_set(payload, '$.oldestAt', ?) WHERE slot=?",
        )
        .bind(mode === 'stale-storage' ? slot - 1_200_001 : slot + 1000, slot)
        .run();
    if (mode === 'complete') {
      expect((await Promise.all([s.run(slot), s.run(slot)])).sort()).toEqual([
        'claimed',
        'ignored',
      ]);
    } else if (!missing) await s.run(slot);
    expect(s.h.pending).toHaveLength(mode === 'complete' ? 1 : 0);
    const claimed = await db
      .prepare('SELECT claimed_at FROM r10c_campaign_slots WHERE at=?')
      .bind(slot)
      .first('claimed_at');
    expect(claimed !== null).toBe(mode === 'complete');
    if (mode === 'complete') {
      expect(await s.run(slot)).toBe('ignored');
      await s.finish();
      expect(await s.run(slot + 180_000)).toBe('settled');
    } else {
      expect(await stopped('r10br2_control')).toBe(1);
      expect(await stopped('r10c_campaign_control')).toBe(transient ? 0 : 1);
    }
  },
  15_000,
);

it('defers a missing storage sample, rejects re-entry, then collects at the next prepared slot', async () => {
  const s = await staged({
    split: 'structural',
    beforeReading(phase, at) {
      if (phase === 'storage' && at === start + 24 * 60_000)
        throw new DeferredSlot('storage', 'storage-coverage');
    },
  });
  const [first, second] = s.stagedSlots;
  const meter = async (slot) => {
    for (const min of [30, 27, 24, 21, 18, 15, 12, 9, 6])
      await s.run(slot - min * 60_000);
  };
  await meter(first);
  expect(await s.run(first - 6 * 60_000)).toBe('deferred');
  expect(await s.run(first)).toBe('deferred');
  expect(s.h.pending).toHaveLength(0);
  await meter(second);
  expect(await s.run(second - 3 * 60_000)).toBe('verified');
  expect(await s.run(second)).toBe('claimed');
  expect(s.h.pending).toHaveLength(1);
  expect(await stopped('r10c_campaign_control')).toBe(0);
  expect(
    await db
      .prepare('SELECT profile_payload FROM r10c_supervisor_meter WHERE slot=?')
      .bind(first)
      .first('profile_payload'),
  ).toBe('deferred:storage');
}, 15_000);

it('stops after authentication is rejected on consecutive prepared slots', async () => {
  const s = await staged({
    split: 'structural',
    beforeReading() {
      throw new DeferredSlot('auth', 'control-http');
    },
  });
  expect(await s.run(start)).toBe('deferred');
  expect(await s.run(start + 3 * 60_000)).toBe('deferred');
  expect(await stopped('r10c_campaign_control')).toBe(0);
  expect(await s.run(start + 36 * 60_000)).toBe('stopped');
  expect(await stopped('r10c_campaign_control')).toBe(1);
  expect(s.h.pending).toHaveLength(0);
});

it('keeps a consumed reservation and ignores its late Queue work after recovering from an expired collection', async () => {
  const s = await staged({ split: 'structural' });
  const [first, second] = s.stagedSlots;
  async function admit(slot) {
    for (const offset of Object.values(structuralOffsets))
      expect(await s.run(slot - offset)).toBe('metered');
    expect(await s.run(slot - 180_000)).toBe('verified');
    expect(await s.run(slot)).toBe('claimed');
  }
  await admit(first);
  const stale = s.h.pending.shift();
  expect(await s.run(first + 180_000)).toBe('deferred');
  await admit(second);
  await s.h.deliver(stale);
  expect(s.h.pending).toHaveLength(1);
  expect(
    await db
      .prepare('SELECT claimed_at FROM r10c_campaign_slots WHERE at=?')
      .bind(first)
      .first('claimed_at'),
  ).toBe(first);
  expect(
    await db
      .prepare('SELECT count(*) AS n FROM r10br4_result WHERE slot=?')
      .bind(first)
      .first('n'),
  ).toBe(0);
}, 15_000);

it.each(['complete', 'missing', 'storage-cpu', 'd1-cpu'])(
  'joins four independent usage receipts before admitting a slot (%s)',
  async (mode) => {
    const s = await staged({
      split: 'usage',
      invalidControlAt:
        mode === 'storage-cpu'
          ? start + 720_000
          : mode === 'd1-cpu'
            ? start + 540_000
            : null,
    });
    expect(await s.run(start)).toBe('profiled');
    expect(await s.run(start + 180_000)).toBe('metered');
    expect(await s.run(start + 180_000)).toBe('ignored');
    expect(await s.run(start + 360_000)).toBe('metered');
    expect(await s.run(start + 540_000)).toBe('metered');
    if (mode !== 'missing')
      expect(await s.run(start + 720_000)).toBe('metered');
    expect(await s.run(start + 900_000)).toBe(
      mode === 'complete' ? 'claimed' : 'stopped',
    );
    expect(s.h.pending).toHaveLength(mode === 'complete' ? 1 : 0);
    expect(s.readUsage.mock.calls.map(([phase]) => phase)).toEqual(
      mode === 'missing'
        ? ['traffic', 'queue', 'd1']
        : ['traffic', 'queue', 'd1', 'storage'],
    );
    expect(s.readAccount).not.toHaveBeenCalled();
  },
  15_000,
);

it('requires independently measured profile evidence before consuming volatile usage', async () => {
  const s = await staged({ split: true, invalidControlAt: start });
  expect(await s.run(start)).toBe('profiled');
  expect(await s.run(start)).toBe('ignored');
  expect(s.readProfile).toHaveBeenCalledTimes(1);
  expect(await s.run(s.stagedSlots[0] - 180_000)).toBe('stopped');
  expect(s.readAccount).not.toHaveBeenCalled();
  expect(s.h.pending).toHaveLength(0);
});

it('carries a current slot profile through volatile metering into a single claim', async () => {
  const s = await staged({ split: true });
  expect(await s.run(start)).toBe('profiled');
  expect(await s.run(s.stagedSlots[0] - 180_000)).toBe('metered');
  expect(await s.run(s.stagedSlots[0])).toBe('claimed');
  expect(await s.run(s.stagedSlots[0])).toBe('ignored');
  expect(s.readAccount).toHaveBeenCalledTimes(1);
});

it('runs only the two metering calls even when a sealed claim or shutdown tick is delivered', async () => {
  const s = await staged({ split: true, meterProbe: true });
  const [slot] = s.stagedSlots;
  expect(await s.run(start)).toBe('profiled');
  expect(await s.run(slot - 180_000)).toBe('metered');
  for (const at of [slot, slot + 180_000, s.closeout, s.expires])
    expect(await s.run(at)).toBe('ignored');
  expect(s.readAccount).toHaveBeenCalledTimes(1);
  expect(s.shutdown).not.toHaveBeenCalled();
  expect(s.h.pending).toHaveLength(0);
  expect(
    await db
      .prepare('SELECT stopped_at FROM r10c_campaign_control WHERE id=1')
      .first('stopped_at'),
  ).toBe(start);
  expect(
    await db
      .prepare('SELECT count(*) AS n FROM r10c_supervisor_meter')
      .first('n'),
  ).toBe(0);
  expect(
    await db
      .prepare('SELECT claimed_at FROM r10c_campaign_slots WHERE at=?')
      .bind(slot)
      .first('claimed_at'),
  ).toBeNull();
});

it('paces metering, claims, settlement and physical shutdown in disjoint timed calls', async () => {
  const s = await staged();
  for (const slot of s.stagedSlots) {
    expect(await s.run(slot - 180_000)).toBe('metered');
    expect(await s.run(slot - 180_000)).toBe('ignored');
    expect(await s.run(slot)).toBe('claimed');
    expect(await s.run(slot)).toBe('ignored');
    await s.finish();
    expect(await s.run(slot + 180_000)).toBe('settled');
  }
  expect(s.shutdown).not.toHaveBeenCalled();
  expect(await s.run(s.closeout)).toBe('verified');
  expect(s.h.env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(12);
  expect(s.readAccount).toHaveBeenCalledTimes(3);
});

it('fails closed when the metering invocation exceeds the official CPU ceiling', async () => {
  const s = await staged({ invalidControlAt: start });
  expect(await s.run(start)).toBe('metered');
  expect(await s.run(s.stagedSlots[0])).toBe('stopped');
  expect(await stopped('r10br2_control')).toBe(1);
  expect(s.h.pending).toHaveLength(0);
  expect(s.shutdown).not.toHaveBeenCalled();
  expect(await s.run(s.stagedSlots[0] + 180_000)).toBe('verified');
});

it('can physically close at the independent post-expiry wake if earlier cleanup was missed', async () => {
  const s = await staged();
  expect(await s.run(s.expires)).toBe('stopped');
  expect(await stopped('r10br2_control')).toBe(1);
  expect(s.shutdown).not.toHaveBeenCalled();
  expect(await s.run(s.expires + 180_000)).toBe('verified');
  expect(s.h.pending).toHaveLength(0);
});

it('requires a fresh snapshot tied to the expected account and generation', async () => {
  const s = await staged();
  expect(await s.run(start)).toBe('metered');
  await db
    .prepare('UPDATE r10c_supervisor_meter SET generation=generation+1')
    .run();
  expect(await s.run(s.stagedSlots[0])).toBe('stopped');
  expect(s.h.pending).toHaveLength(0);
});

it('requires official CPU for the previous settlement even after D1 recorded success', async () => {
  const s = await staged({ invalidControlAt: start + 360_000 });
  expect(await s.run(start)).toBe('metered');
  expect(await s.run(s.stagedSlots[0])).toBe('claimed');
  await s.finish();
  expect(await s.run(s.stagedSlots[0] + 180_000)).toBe('settled');
  expect(await s.run(s.stagedSlots[1] - 180_000)).toBe('metered');
  expect(await s.run(s.stagedSlots[1])).toBe('stopped');
  expect(s.h.pending).toHaveLength(0);
});

it('never claims on a 120-second overrun or missing official metering evidence', async () => {
  const s = await staged({ missing: true });
  expect(await s.run(start)).toBe('metered');
  expect(await s.run(s.stagedSlots[0], 120_001)).toBe('ignored');
  expect(await s.run(s.stagedSlots[0], 120_000)).toBe('stopped');
  expect(s.h.pending).toHaveLength(0);
});

function editorMock({ wide = false, fails = false } = {}) {
  let signedKey = true;
  return vi.fn(async (uri, options) => {
    const path = new URL(uri).pathname;
    const ok = (result) => Response.json({ success: true, result });
    if (path.endsWith('/workers/scripts'))
      return ok([
        ...Object.keys(scriptVersions).map((id) => ({ id })),
        ...(wide ? [{ id: 'unrelated-worker' }] : []),
      ]);
    if (
      !Object.keys(scriptVersions).some((worker) =>
        path.includes('/scripts/' + worker + '/'),
      )
    )
      throw Error('Unapproved worker');
    if (path.endsWith('/schedules')) {
      if (options.method === 'PUT') {
        expect(options.body).toBe('[]');
        if (fails) return new Response(null, { status: 403 });
      }
      return ok({ schedules: [] });
    }
    if (path.endsWith('/subdomain')) {
      if (options.method === 'POST')
        expect(JSON.parse(options.body)).toEqual({
          enabled: false,
          previews_enabled: false,
        });
      return ok({ enabled: false, previews_enabled: false });
    }
    if (
      path.endsWith('/astro-r10br5-processor/secrets/TRIAL_SIGNING_KEY') &&
      options.method === 'DELETE'
    ) {
      signedKey = false;
      return ok(null);
    }
    if (path.endsWith('/secrets'))
      return ok(
        signedKey && path.includes('/astro-r10br5-processor/')
          ? [{ name: 'TRIAL_SIGNING_KEY' }]
          : [],
      );
    throw Error('Unexpected control call');
  });
}

it('settles the third pilot slot on its own closeout wake and verifies shutdown without a fourth collection', async () => {
  const { env, pending, deliver } = await harness();
  const fetcher = editorMock();
  const query = vi.fn(async ({ params }) => ({
    rows: 7,
    data: officialRows(Date.parse(params.start), 62_000),
  }));
  const tick = () =>
    superviseProtectedPilot(
      resolveTrialTick(
        'test-cron',
        time,
        Object.fromEntries(
          [...slots.map(({ at }) => at), manifest.closeoutAt].map((at) => [
            at,
            'test-cron',
          ]),
        ),
      ),
      {
        db,
        queue: env.TRIAL_QUEUE,
        analytics: { query },
        versions: { br6: scriptVersions, r10c: scriptVersions },
        readAccount: async () => usage(time),
        editorToken,
      },
      clock,
      fetcher,
    );
  for (const slot of slots) {
    time = slot.at + 62_000;
    expect((await tick()).result).toBe(true);
    for (const _ of [0, 2, 4, 6]) {
      time += 1100;
      await deliver(pending.shift());
    }
  }
  expect(fetcher).not.toHaveBeenCalled();
  time = manifest.closeoutAt + 61_000;
  expect(await tick()).toMatchObject({
    authorized: true,
    result: 'settled',
    shutdown: 'verified',
  });
  expect(query).toHaveBeenCalledTimes(3);
  expect(env.TRIAL_QUEUE.send).toHaveBeenCalledTimes(12);
  expect(await stopped('r10br2_control')).toBe(1);
  expect(
    fetcher.mock.calls.filter(([, options]) => options.method === 'DELETE'),
  ).toHaveLength(1);
  const beforeReplay = fetcher.mock.calls.length;
  expect((await tick()).shutdown).toBe('ineligible');
  expect(fetcher).toHaveBeenCalledTimes(beforeReplay);
});

it('keeps shutdown writes scoped and bounds retries on a failing control API', async () => {
  const wide = editorMock({ wide: true });
  expect(await shutdownStoppedTrial(db, editorToken, clock, wide)).toBe(
    'ineligible',
  );
  expect(wide).not.toHaveBeenCalled();
  await stopCampaign(db, time);
  expect(await shutdownStoppedTrial(db, editorToken, clock, wide)).toBe(
    'unverified',
  );
  expect(wide).toHaveBeenCalledTimes(1);
  expect(wide.mock.calls[0][1].method).toBe('GET');
  const fails = editorMock({ fails: true });
  expect(await shutdownStoppedTrial(db, editorToken, clock, fails)).toBe(
    'unverified',
  );
  const failedCalls = fails.mock.calls.length;
  expect(await shutdownStoppedTrial(db, editorToken, clock, fails)).toBe(
    'ineligible',
  );
  expect(fails).toHaveBeenCalledTimes(failedCalls);
  expect(await stopped('r10br2_control')).toBe(1);
});

it('clears ingress and signing material before a separate Cron shutdown invocation', async () => {
  const base = editorMock();
  let scheduled = true;
  const fetcher = vi.fn(async (url, options) => {
    if (!new URL(url).pathname.endsWith('/astro-r10br2-trial/schedules'))
      return base(url, options);
    if (options.method === 'PUT') {
      expect(options.body).toBe('[]');
      scheduled = false;
    }
    return Response.json({
      success: true,
      result: { schedules: scheduled ? [{ cron: 'approved' }] : [] },
    });
  });
  expect(await shutdownStagedTrial(db, editorToken, clock, fetcher)).toBe(
    'ineligible',
  );
  await stopCampaign(db, time);
  expect(await shutdownStagedTrial(db, editorToken, clock, fetcher)).toBe(
    'prepared',
  );
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/schedules'))).toBe(
    false,
  );
  expect(
    fetcher.mock.calls.some(
      ([url, opts]) =>
        url.endsWith('/secrets/TRIAL_SIGNING_KEY') && opts.method === 'DELETE',
    ),
  ).toBe(true);
  expect(
    await db
      .prepare('SELECT shutdown_verified_at FROM r10c_campaign_control')
      .first('shutdown_verified_at'),
  ).toBeNull();
  time += 180_000;
  expect(await shutdownStagedTrial(db, editorToken, clock, fetcher)).toBe(
    'verified',
  );
  expect(scheduled).toBe(false);
  const schedules = fetcher.mock.calls.filter(([url]) =>
    url.endsWith('/schedules'),
  );
  expect(schedules).toHaveLength(4);
  expect(
    schedules
      .filter(([url]) => url.endsWith('/astro-r10br2-trial/schedules'))
      .map(([, options]) => options.method),
  ).toEqual(['PUT', 'GET']);
  expect(
    await db
      .prepare('SELECT shutdown_verified_at FROM r10c_campaign_control')
      .first('shutdown_verified_at'),
  ).toBe(time);
  const closedCalls = fetcher.mock.calls.length;
  expect(await shutdownStagedTrial(db, editorToken, clock, fetcher)).toBe(
    'ineligible',
  );
  expect(fetcher.mock.calls).toHaveLength(closedCalls);
});

it('keeps the durable stop when clearing the Cron succeeds but readback still shows a schedule', async () => {
  await stopCampaign(db, time);
  const base = editorMock();
  const stale = (url, options) => {
    if (
      url.endsWith('/astro-r10br2-trial/schedules') &&
      options.method === 'GET'
    )
      return Promise.resolve(
        Response.json({
          success: true,
          result: { schedules: [{ cron: 'pending' }] },
        }),
      );
    return base(url, options);
  };
  expect(await shutdownStagedTrial(db, editorToken, clock, stale)).toBe(
    'prepared',
  );
  expect(await shutdownStagedTrial(db, editorToken, clock, stale)).toBe(
    'unverified',
  );
  expect(
    await db
      .prepare('SELECT stopped,shutdown_verified_at FROM r10c_campaign_control')
      .first(),
  ).toEqual({ stopped: 1, shutdown_verified_at: null });
});

it('closes a Cron-only probe without archiving or changing the previous campaign', async () => {
  const minute = 60_000;
  time += 60 * minute;
  const opensAt = time + 20 * minute;
  await expect(prepareCloseoutProbe(db, opensAt, time)).rejects.toThrow();
  await stopCampaign(db, time);
  await db.prepare('UPDATE r10br2_control SET stopped=1').run();
  await db
    .prepare('UPDATE r10c_campaign_control SET shutdown_verified_at=?')
    .bind(time)
    .run();
  const oldControl = await db
    .prepare('SELECT * FROM r10c_campaign_control')
    .first();
  const plan = await prepareCloseoutProbe(db, opensAt, time);
  await expect(prepareCloseoutProbe(db, opensAt, time)).rejects.toThrow();
  await expect(archiveStoppedTrial(db, start)).rejects.toThrow(
    'DIAGNOSTIC_NOT_CLOSED',
  );

  const fetcher = editorMock();
  const denied = vi.fn(() => {
    throw Error('Unexpected collection effect');
  });
  const wake = (at, cron = plan.cron) => {
    time = at;
    return superviseStagedTick(
      { cron, scheduledTime: at },
      opensAt,
      {
        db,
        queue: { send: denied },
        analytics: { query: denied },
        versions: { br6: scriptVersions, r10c: scriptVersions },
        readAccount: denied,
        closeoutProbe: true,
        shutdown: () =>
          shutdownStagedTrial(db, editorToken, clock, fetcher, true),
      },
      clock,
    );
  };
  expect(await wake(plan.ticks[0], 'other-cron')).toBe('ignored');
  expect(await wake(plan.ticks[0])).toBe('prepared');
  expect(await wake(plan.ticks[1])).toBe('verified');
  const closeCalls = fetcher.mock.calls.length;
  expect(await wake(plan.ticks[2])).toBe('ineligible');
  expect(await wake(plan.ticks[3] + 120_001)).toBe('ignored');
  expect(fetcher.mock.calls).toHaveLength(closeCalls);
  expect(denied).not.toHaveBeenCalled();
  expect(
    await db.prepare('SELECT * FROM r10c_campaign_control').first(),
  ).toEqual(oldControl);
  expect(
    await db
      .prepare(
        'SELECT count(*) AS count FROM r10c_campaign_slots WHERE claimed_at IS NOT NULL',
      )
      .first('count'),
  ).toBe(0);
  await archiveStoppedTrial(db, start);
  expect(await stopped('r10c_closeout_probe_control')).toBe(1);
});

it('rejects a redirected control API response without releasing the stop', async () => {
  await stopCampaign(db, time);
  const fetcher = vi.fn(async () =>
    Response.redirect('https://redirect.invalid/', 302),
  );
  expect(await shutdownStoppedTrial(db, editorToken, clock, fetcher)).toBe(
    'unverified',
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][1].redirect).toBe('manual');
  expect(await stopped('r10br2_control')).toBe(1);
});

it('seals the indexed schedule and rejects other cron expressions and generations', async () => {
  const s = await staged();
  for (const sql of [
    "UPDATE r10c_supervisor_ticks SET phase='claim'",
    'DELETE FROM r10c_supervisor_ticks',
    "INSERT INTO r10c_supervisor_ticks VALUES(1,'bad','claim',1)",
  ]) {
    await expect(db.prepare(sql).run()).rejects.toThrow();
  }
  for (const [cron, generation] of [
    ['wrong', start],
    ['approved-campaign-expression', start - 60000],
  ]) {
    expect(
      await superviseStagedTick(
        { cron, scheduledTime: start },
        generation,
        { db },
        () => start,
      ),
    ).toBe('ignored');
  }
  expect(s.readAccount).not.toHaveBeenCalled();
});

it('rolls back all legacy arming rows when the stage insert fails', async () => {
  const h = await harness();
  await db
    .prepare(
      "CREATE TRIGGER break_stage BEFORE INSERT ON r10br5_stage BEGIN SELECT RAISE(ABORT,'fixture'); END",
    )
    .run();
  expect(await dispatch(h.env.TRIAL_QUEUE)).toBe(false);
  expect(h.pending).toHaveLength(0);
  expect(await stopped('r10c_campaign_control')).toBe(1);
  for (const name of ['r10br2_slots', 'r10br4_arm', 'r10br5_stage']) {
    expect(
      await db.prepare('SELECT count(*) AS n FROM ' + name).first('n'),
    ).toBe(0);
  }
  expect(
    await db
      .prepare('SELECT claimed_at FROM r10c_campaign_slots WHERE ordinal=1')
      .first('claimed_at'),
  ).toBe(start);
});

it('refuses to install or partially seal a timetable in an open generation', async () => {
  const planned = [start + 180000];
  const closeout = start + 540000,
    expires = closeout + 180000;
  const declared = Object.fromEntries(
    supervisorTicks(planned, start, closeout, expires).map(({ at }) => [
      at,
      'approved',
    ]),
  );
  await expect(
    installSchedule(db, planned, start, closeout, expires, declared),
  ).rejects.toThrow();
  expect(
    await db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE name='r10c_supervisor_ticks'",
      )
      .first(),
  ).toBeNull();
});
