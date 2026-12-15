import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  prepareProtectedStability,
  rotateProtectedPilot,
} from '../trials/r10c/pilot-rotation';
import {
  initializeProtectedTrial,
  protectedTrialConsumer,
} from '../trials/r10c/protected-trial';
import { supervisorTicks } from '../trials/r10c/staged-schedule';

const minute = 60_000;
const start = Date.parse('2026-12-14T04:00:00Z');
const legacy = [start - 90 * minute, start - 60 * minute];
let mf;
let db;

function planAt(at, priorPilotCollections, splitMeter) {
  const structural = splitMeter === 'structural';
  const slots = (structural ? [30, 66, 102] : [15, 36, 57]).map((offset) => ({
    at: at + offset * minute,
    variant: 'r10c',
  }));
  const closeoutAt = at + (structural ? 108 : 63) * minute;
  const expiresAt = closeoutAt + 3 * minute;
  const manifest = {
    opensAt: at,
    expiresAt,
    closeoutAt,
    slots,
    builds: { br6: 'a'.repeat(64), r10c: 'b'.repeat(64) },
    ...(priorPilotCollections
      ? { personalPilot: true, priorPilotCollections }
      : {}),
  };
  const crons = Object.fromEntries(
    supervisorTicks(
      slots.map((item) => item.at),
      at,
      closeoutAt,
      expiresAt,
      splitMeter,
    ).map(({ at: tick }) => [tick, '0 0 * * *']),
  );
  return { manifest, crons };
}

async function close(at, claims) {
  const stoppedAt = at + 67 * minute;
  const verifiedAt = stoppedAt + minute;
  await db.batch([
    db
      .prepare(
        'UPDATE r10c_campaign_slots SET claimed_at=at+1 WHERE ordinal<=?',
      )
      .bind(claims),
    db
      .prepare(
        'UPDATE r10c_campaign_control SET stopped=1,stopped_at=?,shutdown_verified_at=?',
      )
      .bind(stoppedAt, verifiedAt),
  ]);
  return { opensAt: at, stoppedAt, verifiedAt };
}

beforeEach(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      host: '127.0.0.1',
      port: 0,
      compatibilityDate: '2026-11-11',
      script:
        'export default { fetch() { return new Response(null, {status: 404}); } };',
      d1Databases: ['TRIAL'],
    }),
  );
  db = await mf.getD1Database('TRIAL');
  const old = planAt(start, 0, true);
  await initializeProtectedTrial(db, {
    ...old.manifest,
    splitMeter: true,
    stagedCrons: old.crons,
  });
  for (const time of legacy)
    await db.batch([
      db
        .prepare(`CREATE TABLE archive_${time}_r10c_campaign_control AS SELECT id,
      ? AS opens_at,? AS expires_at,1 AS stopped,? AS stopped_at,? AS shutdown_verified_at
      FROM r10c_campaign_control`)
        .bind(time, time + 1, time + 2, time + 3),
      db.prepare(`CREATE TABLE archive_${time}_r10c_campaign_slots AS SELECT at+1 AS claimed_at
      FROM r10c_campaign_slots WHERE ordinal<=2`),
    ]);
  await db
    .prepare('INSERT INTO r10br4_quarantine VALUES(?,?,?)')
    .bind('evidence', '{"signed":"raw"}', 1)
    .run();
}, 15_000);

afterEach(async () => mf.dispose(), 15_000);

it('archives exact prior payloads and rotates later batches with fixed tables and a verified cumulative count', async () => {
  const previous = await close(start, 1);
  const first = planAt(start + 90 * minute, 5, 'usage');
  const costs = await rotateProtectedPilot(db, {
    previous,
    next: first.manifest,
    crons: first.crons,
    legacyGenerations: legacy,
  });
  expect(costs).toMatchObject({ ddl: 17, statements: expect.any(Number) });
  const row = await db
    .prepare(
      "SELECT value FROM r10c_pilot_evidence WHERE generation=? AND source='r10br4_quarantine'",
    )
    .bind(start)
    .first('value');
  expect(JSON.parse(row)).toEqual({
    capture_id: 'evidence',
    signed_body: '{"signed":"raw"}',
    parsed_items: 1,
  });
  expect(
    await db
      .prepare('SELECT count(*) AS total FROM r10br4_quarantine')
      .first('total'),
  ).toBe(0);
  expect(
    await db
      .prepare('SELECT cumulative FROM r10c_retired_pilot WHERE generation=?')
      .bind(start)
      .first('cumulative'),
  ).toBe(5);
  expect(
    await db.prepare('SELECT stopped_at FROM r10c_campaign_control').first(),
  ).toEqual({ stopped_at: null });
  await expect(
    db.prepare('UPDATE r10c_campaign_control SET opens_at=?').bind(start).run(),
  ).rejects.toThrow('terminal pilot control');
  const denied = vi.fn();
  const consume = protectedTrialConsumer(
    { resolve: denied, fetch: denied },
    () => first.manifest.slots[0].at,
  );
  await consume(
    {
      messages: [
        {
          body: {
            slot: start + 12 * minute,
            generation: start + 12 * minute + 1,
            phase: 0,
          },
        },
      ],
    },
    { TRIAL_DB: db, TRIAL_QUEUE: { send: denied } },
    {},
  );
  expect(denied).not.toHaveBeenCalled();
  await expect(
    db.prepare('DELETE FROM r10c_pilot_evidence').run(),
  ).rejects.toThrow('retained pilot evidence');
  await expect(
    db
      .prepare("INSERT INTO r10c_supervisor_ticks VALUES(1,'a','meter',1)")
      .run(),
  ).rejects.toThrow('sealed schedule');

  const second = planAt(start + 180 * minute, 6, 'usage');
  // Model the bounded original schedule and receipt schema from before storage splitting.
  await db.batch([
    db.prepare(`DROP TRIGGER r10c_schedule_${start}_UPDATE`),
    db.prepare(
      "UPDATE r10c_supervisor_ticks SET phase='meter' WHERE phase='storage'",
    ),
    db.prepare(`CREATE TRIGGER r10c_schedule_${start}_UPDATE BEFORE UPDATE ON r10c_supervisor_ticks
      BEGIN SELECT RAISE(ABORT,'sealed schedule'); END`),
    db.prepare('DROP TABLE r10c_supervisor_usage'),
    db.prepare(`CREATE TABLE r10c_supervisor_usage (
      slot INTEGER NOT NULL REFERENCES r10c_campaign_slots(at),
      phase TEXT NOT NULL CHECK(phase IN('traffic','queue','d1')),
      generation INTEGER NOT NULL, account TEXT NOT NULL, started_at INTEGER NOT NULL,
      recorded_at INTEGER, payload TEXT, PRIMARY KEY(slot,phase))`),
    db
      .prepare(
        "INSERT INTO r10c_supervisor_usage VALUES (?,'d1',?,'original',?,?,?)",
      )
      .bind(
        first.manifest.slots[0].at,
        first.manifest.opensAt,
        first.manifest.opensAt,
        first.manifest.opensAt,
        '{"reads":55,"trialDbBytes":100}',
      ),
  ]);
  const firstClosed = await close(first.manifest.opensAt, 1);
  await expect(
    db
      .prepare('UPDATE r10c_campaign_control SET stopped=0,stopped_at=NULL')
      .run(),
  ).rejects.toThrow('terminal pilot control');
  const again = await rotateProtectedPilot(db, {
    previous: firstClosed,
    next: second.manifest,
    crons: second.crons,
  });
  expect(again).toMatchObject({ ddl: 2, statements: 33 });
  const retained = await db
    .prepare(
      "SELECT value FROM r10c_pilot_evidence WHERE generation=? AND source='r10c_supervisor_usage'",
    )
    .bind(first.manifest.opensAt)
    .first('value');
  expect(JSON.parse(retained).payload).toBe('{"reads":55,"trialDbBytes":100}');
  expect(
    await db
      .prepare('SELECT cumulative FROM r10c_retired_pilot ORDER BY generation')
      .all(),
  ).toMatchObject({ results: [{ cumulative: 5 }, { cumulative: 6 }] });
  expect(
    await db
      .prepare('SELECT claimed_at FROM r10c_campaign_slots WHERE at=?')
      .bind(first.manifest.slots[0].at)
      .first(),
  ).toBeNull();
  expect(
    await db
      .prepare(
        `SELECT count(*) AS total FROM archive_${legacy[0]}_r10c_campaign_slots`,
      )
      .first('total'),
  ).toBe(2);
  const cancelled = second.manifest.opensAt - minute;
  await db
    .prepare(
      'UPDATE r10c_campaign_control SET stopped_at=?,shutdown_verified_at=?',
    )
    .bind(cancelled, cancelled + 1)
    .run();
  const third = planAt(second.manifest.opensAt + 50 * minute, 6, 'usage');
  const reused = await rotateProtectedPilot(db, {
    previous: {
      opensAt: second.manifest.opensAt,
      stoppedAt: cancelled,
      verifiedAt: cancelled + 1,
    },
    next: third.manifest,
    crons: third.crons,
  });
  expect(reused).toMatchObject({ ddl: 0, statements: 31 });
  expect(
    await db
      .prepare(
        'SELECT cumulative,claimed FROM r10c_retired_pilot ORDER BY generation DESC LIMIT 1',
      )
      .first(),
  ).toEqual({ cumulative: 6, claimed: 0 });
}, 15_000);

it('rolls back the full bootstrap if the terminal receipt or cumulative attempt count is wrong', async () => {
  const previous = await close(start, 1);
  const first = planAt(start + 90 * minute, 4, 'usage');
  const request = {
    previous,
    next: first.manifest,
    crons: first.crons,
    legacyGenerations: legacy,
  };
  await expect(rotateProtectedPilot(db, request)).rejects.toThrow();
  expect(
    await db
      .prepare("SELECT name FROM sqlite_schema WHERE name='r10c_retired_pilot'")
      .first(),
  ).toBeNull();
  expect(
    await db
      .prepare('SELECT opens_at,stopped,stopped_at FROM r10c_campaign_control')
      .first(),
  ).toEqual({ opens_at: start, stopped: 1, stopped_at: previous.stoppedAt });
  expect(
    await db
      .prepare('SELECT count(*) AS total FROM r10br4_quarantine')
      .first('total'),
  ).toBe(1);
  await expect(
    db.prepare('DELETE FROM r10c_supervisor_ticks').run(),
  ).rejects.toThrow('sealed schedule');
}, 15_000);

it('installs structural ticks once while retaining prior receipts and the fixed-table pilot count', async () => {
  const previous = await close(start, 1);
  const old = planAt(start + 90 * minute, 5, 'usage');
  await rotateProtectedPilot(db, {
    previous,
    next: old.manifest,
    crons: old.crons,
    legacyGenerations: legacy,
  });
  await db
    .prepare(
      `INSERT INTO r10c_supervisor_usage VALUES(?,'d1',?,'old-account',1,2,'{"reads":38}')`,
    )
    .bind(old.manifest.slots[0].at, old.manifest.opensAt)
    .run();
  const closed = await close(old.manifest.opensAt, 1);
  const structural = planAt(start + 180 * minute, 6, 'structural');
  const first = await rotateProtectedPilot(db, {
    previous: closed,
    next: structural.manifest,
    crons: structural.crons,
    structural: true,
  });
  expect(first.ddl).toBe(2);
  expect(
    await db
      .prepare('SELECT count(*) FROM r10c_supervisor_ticks')
      .first('count(*)'),
  ).toBe(40);
  expect(
    (
      await db
        .prepare('SELECT phase FROM r10c_supervisor_ticks ORDER BY at LIMIT 11')
        .all()
    ).results.map((x) => x.phase),
  ).toEqual([
    'roster',
    'cron-a',
    'cron-b',
    'roster-check',
    'plan',
    'traffic',
    'queue',
    'd1',
    'storage',
    'verify',
    'claim',
  ]);
  const kept = await db
    .prepare(
      "SELECT value FROM r10c_pilot_evidence WHERE generation=? AND source='r10c_supervisor_usage'",
    )
    .bind(closed.opensAt)
    .first('value');
  expect(JSON.parse(kept).payload).toBe('{"reads":38}');
  const cancelled = structural.manifest.opensAt - minute;
  await db
    .prepare(
      'UPDATE r10c_campaign_control SET stopped_at=?,shutdown_verified_at=?',
    )
    .bind(cancelled, cancelled + 1)
    .run();
  const follow = planAt(start + 270 * minute, 6, 'structural');
  const next = await rotateProtectedPilot(db, {
    previous: {
      opensAt: structural.manifest.opensAt,
      stoppedAt: cancelled,
      verifiedAt: cancelled + 1,
    },
    next: follow.manifest,
    crons: follow.crons,
    structural: true,
  });
  expect(next.ddl).toBe(0);
  expect(
    await db
      .prepare(
        'SELECT cumulative FROM r10c_retired_pilot ORDER BY generation DESC LIMIT 1',
      )
      .first('cumulative'),
  ).toBe(6);
}, 15_000);

it('opens one 30-slot stability window only after three signed and settled Pilot results', async () => {
  const original = await close(start, 1);
  const pilot = planAt(start + 90 * minute, 5, 'usage');
  await rotateProtectedPilot(db, {
    previous: original,
    next: pilot.manifest,
    crons: pilot.crons,
    legacyGenerations: legacy,
  });
  await db.prepare('UPDATE r10c_campaign_control SET stopped=0').run();
  await db.batch(
    pilot.manifest.slots.flatMap(({ at }, i) => {
      const capture = `capture-${i}`;
      return [
        db
          .prepare('UPDATE r10c_campaign_slots SET claimed_at=at+1 WHERE at=?')
          .bind(at),
        db
          .prepare(
            'INSERT INTO r10br2_slots(ordinal,scheduled_at,started_at) VALUES(?,?,?)',
          )
          .bind(i + 1, at, at + 1),
        db
          .prepare('INSERT INTO r10br4_quarantine VALUES(?,?,1)')
          .bind(capture, '{}'),
        db
          .prepare(
            "INSERT INTO r10br4_result(slot,result,completed_at,capture_id) VALUES(?,'signed-quarantine',?,?)",
          )
          .bind(at, at + 10, capture),
      ];
    }),
  );
  await db
    .prepare(
      'UPDATE r10c_campaign_slots SET settled_at=at+3*60000 WHERE ordinal<3',
    )
    .run();
  const previous = await close(pilot.manifest.opensAt, 3);
  const opensAt = start + 180 * minute;
  const slots = Array.from({ length: 30 }, (_, i) => ({
    at: opensAt + (15 + i * 21) * minute,
    variant: 'r10c',
  }));
  const closeoutAt = opensAt + 630 * minute;
  const next = {
    opensAt,
    closeoutAt,
    expiresAt: closeoutAt + 3 * minute,
    slots,
    builds: pilot.manifest.builds,
  };
  const crons = Object.fromEntries(
    supervisorTicks(
      slots.map(({ at }) => at),
      opensAt,
      closeoutAt,
      next.expiresAt,
      'usage',
    ).map(({ at }) => [at, '0 0 * * *']),
  );
  const request = { previous, next, crons, completedPilotAttempts: 8 };
  await expect(prepareProtectedStability(db, request)).rejects.toThrow();
  expect(
    await db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE name='r10c_stability_prepared'",
      )
      .first(),
  ).toBeNull();
  await db
    .prepare(
      'UPDATE r10c_campaign_slots SET settled_at=at+3*60000 WHERE ordinal=3',
    )
    .run();
  await prepareProtectedStability(db, request);
  expect(
    await db
      .prepare('SELECT slot_count FROM r10c_stability_prepared')
      .first('slot_count'),
  ).toBe(30);
  expect(
    await db
      .prepare(
        'SELECT cumulative FROM r10c_retired_pilot ORDER BY generation DESC LIMIT 1',
      )
      .first('cumulative'),
  ).toBe(8);
  expect(
    await db
      .prepare('SELECT stopped FROM r10c_campaign_control')
      .first('stopped'),
  ).toBe(1);
  await expect(
    db
      .prepare("INSERT INTO r10c_supervisor_ticks VALUES(1,'a','meter',1)")
      .run(),
  ).rejects.toThrow('sealed schedule');
}, 20_000);
