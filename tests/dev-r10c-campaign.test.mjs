import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeCampaign,
  reserveCampaignSlot,
  settleCampaignSlot,
} from '../trials/r10c/campaign';

const start = Date.parse('2026-12-11T00:00:00Z');
const interval = 5 * 60_000;
const day = 86_400_000;
const builds = { br6: 'a'.repeat(64), r10c: 'b'.repeat(64) };
const slots = Array.from({ length: 4 }, (_, index) => ({
  at: start + index * interval,
  variant: index < 3 ? 'r10c' : 'br6',
}));
const manifest = { opensAt: start, expiresAt: start + day, builds, slots };

const reading = (time, changes = {}) => ({
  measuredAt: time,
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
  ...changes,
});

const proof = (slot) => ({
  scheduledAt: slot.at,
  build: builds[slot.variant],
  verifiedQuarantine: true,
  invocations: [
    'cron',
    'robots',
    'rss',
    'sign',
    'quarantine',
    'fixture-robots',
    'fixture-rss',
  ].map((phase) => ({
    phase,
    status: 'ok',
    cpuUs: 7900,
    startupUs: 1400,
    requests: 1,
  })),
});

let runtime;
let db;
beforeEach(async () => {
  runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      host: '127.0.0.1',
      port: 0,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['CAMPAIGN_FIXTURE'],
    }),
  );
  db = await runtime.getD1Database('CAMPAIGN_FIXTURE');
});
afterEach(async () => {
  await runtime.dispose();
});

async function activate() {
  await initializeCampaign(db, manifest);
  await db
    .prepare('UPDATE r10c_campaign_control SET stopped=0 WHERE id=1')
    .run();
}
const reserve = (slot, evidence = reading(slot.at)) =>
  reserveCampaignSlot(db, slot.at, slot.at, evidence);

describe('isolated R10C campaign protection', () => {
  it('validates the full immutable manifest and remains stopped on provisioning', async () => {
    await expect(
      initializeCampaign(db, {
        ...manifest,
        expiresAt: start + 12 * day + 60_000,
      }),
    ).rejects.toThrow('INVALID_CAMPAIGN_MANIFEST');
    await expect(
      initializeCampaign(db, {
        ...manifest,
        slots: Array.from({ length: 101 }, (_, index) => ({
          at: start + index * 60_000,
          variant: 'r10c',
        })),
      }),
    ).rejects.toThrow('INVALID_CAMPAIGN_SLOT');
    const large = Array.from({ length: 1200 }, (_, index) => ({
      at: start + Math.floor(index / 100) * day + (index % 100) * interval,
      variant: index < 600 ? 'r10c' : 'br6',
    }));
    await initializeCampaign(db, {
      ...manifest,
      slots: large,
      expiresAt: start + 12 * day,
    });
    expect(
      await db
        .prepare('SELECT COUNT(*) FROM r10c_campaign_slots')
        .first('COUNT(*)'),
    ).toBe(1200);
    expect(await reserve(slots[0])).toBeNull();
  });

  it('claims once under contention and enforces three complete proof decisions before more work', async () => {
    await activate();
    const contender = await Promise.all([reserve(slots[0]), reserve(slots[0])]);
    expect(contender.filter(Boolean)).toEqual([
      { ordinal: 1, variant: 'r10c', build: builds.r10c },
    ]);
    expect(await reserve(slots[1])).toBeNull();
    expect(
      await settleCampaignSlot(db, start + 1000, {
        ...proof(slots[0]),
        invocations: proof(slots[0]).invocations.slice(1),
      }),
    ).toBe(false);
    for (let i = 0; i < 3; i++) {
      if (i > 0)
        expect(await reserve(slots[i])).toMatchObject({ ordinal: i + 1 });
      expect(
        await settleCampaignSlot(db, slots[i].at + 1000, proof(slots[i])),
      ).toBe(true);
    }
    expect(await reserve(slots[3])).toMatchObject({
      ordinal: 4,
      variant: 'br6',
      build: builds.br6,
    });
  });

  it('latches a measured CPU failure without subtracting startup and refuses a later successful replay', async () => {
    await activate();
    expect(await reserve(slots[0])).not.toBeNull();
    const sample = proof(slots[0]);
    sample.invocations[1].cpuUs = 10_001;
    expect(await settleCampaignSlot(db, start + 1000, sample)).toBe(false);
    expect(await settleCampaignSlot(db, start + 2000, proof(slots[0]))).toBe(
      false,
    );
    expect(await reserve(slots[1])).toBeNull();
    expect(
      await db
        .prepare('SELECT stopped FROM r10c_campaign_control')
        .first('stopped'),
    ).toBe(1);
  });

  it('blocks stale or missing byte usage, an unknown plan, backlog, expiry and budget exhaustion', async () => {
    await activate();
    for (const changes of [
      { measuredAt: start - 1 },
      { telemetryBytes: undefined },
      { plan: 'unknown' },
      { queueBacklog: 1 },
      { projectDbBytes: 319_000_000 },
      { requests: 63_991 },
      { queueOps: 7984 },
      { telemetryBytes: 399_900_000 },
    ])
      expect(await reserve(slots[0], reading(start, changes))).toBeNull();
    expect(
      await reserveCampaignSlot(db, start, start + 120_001, reading(start)),
    ).toBeNull();
    expect(await reserve(slots[0])).not.toBeNull();
    expect(await settleCampaignSlot(db, start + day, proof(slots[0]))).toBe(
      false,
    );
  });

  it('retains reservations after a fresh but delayed provider snapshot', async () => {
    await activate();
    expect(await reserve(slots[0])).not.toBeNull();
    expect(await settleCampaignSlot(db, start + 1000, proof(slots[0]))).toBe(
      true,
    );
    expect(
      await reserve(slots[1], reading(slots[1].at, { requests: 63_990 })),
    ).toBeNull();
    expect(
      await reserve(slots[1], reading(slots[1].at, { requests: 63_981 })),
    ).not.toBeNull();
  });

  it('starts the UTC-day ordinal again while preserving the predecessor gate', async () => {
    const crossing = slots.map((slot, index) =>
      index === 0 ? slot : { ...slot, at: slot.at + day },
    );
    await initializeCampaign(db, {
      ...manifest,
      expiresAt: start + 2 * day,
      slots: crossing,
    });
    await db
      .prepare('UPDATE r10c_campaign_control SET stopped=0 WHERE id=1')
      .run();
    const next = crossing[1];
    expect(await reserve(crossing[0])).not.toBeNull();
    const usage = reading(next.at, { requests: 63_990 });
    expect(await reserve(next, usage)).toBeNull();
    expect(await settleCampaignSlot(db, start + 1000, proof(crossing[0]))).toBe(
      true,
    );
    expect(await reserve(next, usage)).toMatchObject({ ordinal: 2 });
  });
});
