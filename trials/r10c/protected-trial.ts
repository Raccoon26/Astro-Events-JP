import fixture, { trialRssPath } from '../../src/unattended/trial-endpoint';
import { trialQueueConsumer } from '../../src/unattended/trial-queue';
import {
  type TrialQueueEnv,
  type TrialQueueWork,
  trialStageSchema,
} from '../../src/unattended/trial-queue-scheduler';
import type { TrialIo } from '../../src/unattended/trial-transport';
import { workersDevTrialSchemaFor } from '../../src/unattended/workers-dev-trial';
import {
  type AccountReading,
  type CampaignManifest,
  initializeCampaign,
  maxCampaignSlots,
  reserveCampaignSlot,
  stopCampaign,
} from './campaign';
import { trialCollectionMs, trialStartDelayMs } from './timing';

const open =
  'c.stopped=0 AND c.stopped_at IS NULL AND c.opens_at<=?1 AND c.expires_at>?1';

const trialTables = [
  'r10c_campaign_control',
  'r10c_campaign_slots',
  'r10br2_control',
  'r10br2_slots',
  'r10br4_arm',
  'r10br4_result',
  'r10br4_quarantine',
  'r10br5_stage',
  'r10c_fixture_receipts',
] as const;

function archivePrefix(opensAt: number) {
  if (!Number.isSafeInteger(opensAt) || opensAt <= 0)
    throw Error('INVALID_ARCHIVED_TRIAL');
  return `archive_${opensAt}_`;
}

async function trialTableNames(db: D1Database) {
  const tables = await db
    .prepare(`SELECT name FROM sqlite_schema
      WHERE type='table' AND name NOT IN('_cf_KV','sqlite_sequence')`)
    .all<{ name: string }>();
  return tables.results.map(({ name }) => name);
}

/** Operator-only rotation after the old trial has closed and unbound. */
export async function archiveStoppedTrial(db: D1Database, oldOpensAt: number) {
  const prefix = archivePrefix(oldOpensAt);
  const tables = await trialTableNames(db);
  if (
    tables.length !== trialTables.length ||
    !trialTables.every((t) => tables.includes(t))
  )
    throw Error('ARCHIVE_SCHEMA_MISMATCH');
  const stopped = await db
    .prepare(`SELECT 1 FROM r10c_campaign_control
    WHERE id=1 AND opens_at=? AND stopped=1 AND stopped_at IS NOT NULL
    AND shutdown_verified_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=1)`)
    .bind(oldOpensAt)
    .first();
  if (!stopped) throw Error('ARCHIVE_TRIAL_NOT_CLOSED');
  await db.batch(
    trialTables.map((t) =>
      db.prepare(`ALTER TABLE ${t} RENAME TO ${prefix}${t}`),
    ),
  );
}

/**
 * Both controls start stopped. A sealed prior run may remain as an archive.
 * The bridge makes a campaign stop visible to legacy stage authorizations
 * in the same D1 transaction. Never attach the BR6 scheduler to this database.
 */
export async function initializeProtectedTrial(
  db: D1Database,
  manifest: CampaignManifest,
  archivedOpensAt?: number,
) {
  const tables = await trialTableNames(db);
  if (archivedOpensAt === undefined) {
    if (tables.length) throw Error('TRIAL_DATABASE_NOT_EMPTY');
  } else {
    const prefix = archivePrefix(archivedOpensAt);
    if (
      tables.length !== trialTables.length ||
      !trialTables.every((t) => tables.includes(prefix + t))
    )
      throw Error('ARCHIVE_SCHEMA_MISMATCH');
    const stopped = await db
      .prepare(`SELECT 1 FROM ${prefix}r10c_campaign_control
      WHERE id=1 AND opens_at=? AND expires_at<=? AND stopped=1
      AND stopped_at IS NOT NULL AND shutdown_verified_at IS NOT NULL`)
      .bind(archivedOpensAt, manifest.opensAt)
      .first();
    if (!stopped) throw Error('ARCHIVE_TRIAL_NOT_CLOSED');
  }
  await initializeCampaign(db, manifest);
  await db.batch(
    [
      ...workersDevTrialSchemaFor(maxCampaignSlots),
      trialStageSchema,
      `CREATE TABLE r10c_fixture_receipts (
        slot INTEGER NOT NULL REFERENCES r10c_campaign_slots(at),
        phase INTEGER NOT NULL CHECK(phase IN(1,3)), PRIMARY KEY(slot,phase)
      )`,
      'INSERT INTO r10br2_control VALUES(1,1)',
      `CREATE TRIGGER r10c_stop_stages_${manifest.opensAt} AFTER UPDATE ON r10c_campaign_control
      WHEN NEW.stopped=1 OR NEW.stopped_at IS NOT NULL
      BEGIN UPDATE r10br2_control SET stopped=1 WHERE id=1; END`,
    ].map((sql) => db.prepare(sql)),
  );
}

/** Enforce expiry or the end of a fully settled manifest on a supervisor wake. */
export async function sealClosedCampaign(db: D1Database, now: number) {
  if (!Number.isSafeInteger(now) || now < 0)
    throw Error('INVALID_CAMPAIGN_CLOCK');
  const closed = await db
    .prepare(`UPDATE r10c_campaign_control SET stopped=1,stopped_at=?1
      WHERE id=1 AND stopped_at IS NULL
      AND (expires_at<=?1 OR (stopped=0 AND EXISTS (
        SELECT 1 FROM r10c_campaign_slots WHERE settled_at IS NOT NULL
          AND ordinal=(SELECT MAX(ordinal) FROM r10c_campaign_slots)
      ))) RETURNING id`)
    .bind(now)
    .first();
  return closed !== null;
}

type Sender = NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;

async function sendProtected(
  db: D1Database,
  queue: Sender,
  clock: () => number,
  message: TrialQueueWork,
  options?: QueueSendOptions,
) {
  const eligible = await db
    .prepare(`SELECT 1 FROM r10c_campaign_control c
          JOIN r10c_campaign_slots s ON s.at=?2 AND s.claimed_at=?3
          JOIN r10br5_stage p ON p.slot=s.at AND p.generation=s.claimed_at
          WHERE c.id=1 AND ${open} AND s.settled_at IS NULL AND p.deadline>?1 AND p.phase=?4
            AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)`)
    .bind(clock(), message.slot, message.generation, message.phase)
    .first();
  if (!eligible || clock() >= message.generation + trialCollectionMs)
    return false;
  await queue.send(message, options);
  return true;
}

/** Called by a trial-only supervisor with a fresh, independently measured snapshot. */
export async function dispatchProtectedSlot(
  db: D1Database,
  queue: Sender,
  scheduledAt: number,
  account: AccountReading,
  clock = Date.now,
) {
  const now = clock();
  if (await sealClosedCampaign(db, now)) return false;
  if (now < scheduledAt || now - scheduledAt > trialStartDelayMs) return false;
  const claim = await reserveCampaignSlot(db, scheduledAt, now, account);
  if (!claim) {
    const missed = await db
      .prepare(`SELECT 1 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=?2
        WHERE c.id=1 AND ${open} AND s.claimed_at IS NULL`)
      .bind(now, scheduledAt)
      .first();
    if (missed) await stopCampaign(db, clock());
    return false;
  }
  if (clock() - scheduledAt > trialStartDelayMs) {
    await stopCampaign(db, clock());
    return false;
  }
  const permit = `SELECT s.ordinal FROM r10c_campaign_control c
    JOIN r10c_campaign_slots s ON s.at=?2 AND s.claimed_at=?1
    WHERE c.id=1 AND ${open}`;
  try {
    const [, , , stage] = await db.batch([
      db
        .prepare(
          `UPDATE r10br2_control SET stopped=0 WHERE id=1 AND EXISTS(${permit})`,
        )
        .bind(now, scheduledAt),
      db
        .prepare(`INSERT INTO r10br2_slots(ordinal,scheduled_at,started_at)
        SELECT ordinal,?2,?1 FROM (${permit})`)
        .bind(now, scheduledAt),
      db
        .prepare(`INSERT INTO r10br4_arm(slot,armed_at,mode)
        SELECT ?2,?2,'https' WHERE EXISTS(${permit})`)
        .bind(now, scheduledAt),
      db
        .prepare(`INSERT INTO r10br5_stage(slot,generation,armed_at,deadline)
        SELECT ?2,?1,?2,MIN(?1+?3,expires_at) FROM r10c_campaign_control
        WHERE id=1 AND EXISTS(${permit})`)
        .bind(now, scheduledAt, trialCollectionMs),
    ]);
    if (stage?.meta.changes !== 1) return false;
    return await sendProtected(db, queue, clock, {
      slot: scheduledAt,
      generation: now,
      phase: 0,
    });
  } catch {
    await stopCampaign(db, clock());
    return false;
  }
}

/** A residual delivery is acknowledged by returning, without retry or new work. */
export function protectedTrialConsumer(io: TrialIo, clock = Date.now) {
  const consume = trialQueueConsumer(io, clock).queue;
  if (!consume) throw Error('TRIAL_QUEUE_HANDLER_MISSING');
  const handler: typeof consume = async (batch, env, ctx) => {
    const { TRIAL_DB: db, TRIAL_QUEUE: queue } = env;
    if (!db || !queue) return;
    await consume(
      batch,
      {
        ...env,
        TRIAL_QUEUE: {
          async send(message, options) {
            await sendProtected(db, queue, clock, message, options);
          },
        },
      },
      ctx,
    );
  };
  return handler;
}

export function protectedFixture(clock = Date.now) {
  return async (
    request: Parameters<typeof fixture.fetch>[0],
    env: { ENDPOINT_HOST?: string; TRIAL_DB?: D1Database },
  ) => {
    const response = fixture.fetch(request, env);
    if (!response.ok || !env.TRIAL_DB)
      return new Response(null, { status: 404 });
    try {
      const path = new URL(request.url).pathname;
      const eligible =
        await env.TRIAL_DB.prepare(`INSERT OR IGNORE INTO r10c_fixture_receipts
        SELECT s.at,p.phase FROM r10c_campaign_control c
        JOIN r10c_campaign_slots s ON s.at>?1-?3 AND s.at<=?1
        JOIN r10br5_stage p ON p.slot=s.at AND p.generation=s.claimed_at
        WHERE c.id=1 AND ${open} AND s.settled_at IS NULL AND p.deadline>?1 AND p.phase=?2
        RETURNING slot`)
          .bind(
            clock(),
            path === trialRssPath ? 3 : 1,
            trialStartDelayMs + trialCollectionMs,
          )
          .first();
      if (eligible) return response;
    } catch {
      // An unavailable guard must never expose the fixture.
    }
    return new Response(null, { status: 404 });
  };
}
