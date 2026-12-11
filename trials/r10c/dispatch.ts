import type {
  TrialQueueEnv,
  TrialQueueWork,
} from '../../src/unattended/trial-queue-scheduler';
import {
  type AccountReading,
  reserveCampaignSlot,
  stopCampaign,
} from './campaign';
import { trialCollectionMs, trialStartDelayMs } from './timing';

export const openTrial =
  'c.stopped=0 AND c.stopped_at IS NULL AND c.opens_at<=?1 AND c.expires_at>?1';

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

export async function sendProtected(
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
          WHERE c.id=1 AND ${openTrial} AND s.settled_at IS NULL AND p.deadline>?1 AND p.phase=?4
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
  mode?: 'staged',
) {
  const now = clock();
  if (await sealClosedCampaign(db, now)) return false;
  if (now < scheduledAt || now - scheduledAt > trialStartDelayMs) return false;
  const claim = await reserveCampaignSlot(db, scheduledAt, now, account, mode);
  if (!claim) {
    const missed = await db
      .prepare(`SELECT 1 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=?2
        WHERE c.id=1 AND ${openTrial} AND s.claimed_at IS NULL`)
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
    WHERE c.id=1 AND ${openTrial}`;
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
