import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trialHostname } from '../src/unattended/trial-transport';
import { stopCampaign } from '../trials/r10c/campaign';
import { shutdownStoppedTrial } from '../trials/r10c/control-plane';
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
import { resolveTrialTick } from '../trials/r10c/timing';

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
