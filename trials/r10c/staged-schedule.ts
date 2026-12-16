import { maxCampaignSlots } from './campaign';
import {
  controlTickMs,
  splitProfileOffset,
  structuralOffsets,
  trialMinuteMs,
  trialStartDelayMs,
  usageOffsets,
} from './timing';

const offset = controlTickMs;
const dayMs = 1440 * trialMinuteMs;
type Tick = Readonly<{
  at: number;
  phase:
    | 'profile'
    | 'meter'
    | keyof typeof usageOffsets
    | 'plan'
    | 'cron-a'
    | 'cron-b'
    | 'roster'
    | 'roster-check'
    | 'verify'
    | 'claim'
    | 'settle'
    | 'stop';
  slot: number;
}>;
/** Start-to-start spacing ensures that official event windows remain disjoint. */
export function supervisorTicks(
  slots: readonly number[],
  opensAt: number,
  closeoutAt: number,
  expiresAt: number,
  splitMeter: boolean | 'usage' | 'structural' = false,
) {
  if (
    !slots.length ||
    slots.length > maxCampaignSlots ||
    !Number.isSafeInteger(opensAt) ||
    opensAt <= 0 ||
    opensAt % trialMinuteMs !== 0
  )
    throw Error('INVALID_SUPERVISOR_MANIFEST');
  const ticks: Tick[] = [];
  const firstOffset =
    splitMeter === 'structural'
      ? structuralOffsets.roster
      : splitMeter === 'usage'
        ? splitProfileOffset
        : (splitMeter ? 2 : 1) * offset;
  let earliest = opensAt;
  for (const slot of slots) {
    if (
      !Number.isSafeInteger(slot) ||
      slot % trialMinuteMs !== 0 ||
      slot - firstOffset < earliest ||
      Math.floor((slot - firstOffset) / dayMs) !==
        Math.floor((slot + offset + trialStartDelayMs) / dayMs)
    )
      throw Error('INVALID_SUPERVISOR_SLOT');
    if (splitMeter === 'structural') {
      for (const phase of [
        'roster',
        'cron-a',
        'cron-b',
        'roster-check',
        'plan',
        'traffic',
        'queue',
        'd1',
        'storage',
      ] as const)
        ticks.push({ at: slot - structuralOffsets[phase], phase, slot });
      ticks.push({ at: slot - offset, phase: 'verify', slot });
    } else {
      if (splitMeter)
        ticks.push({ at: slot - firstOffset, phase: 'profile', slot });
      if (splitMeter === 'usage') {
        for (const phase of ['traffic', 'queue', 'd1', 'storage'] as const)
          ticks.push({ at: slot - usageOffsets[phase], phase, slot });
      } else ticks.push({ at: slot - offset, phase: 'meter', slot });
    }
    ticks.push(
      { at: slot, phase: 'claim', slot },
      { at: slot + offset, phase: 'settle', slot },
    );
    earliest = slot + 2 * offset;
  }
  if (
    !Number.isSafeInteger(closeoutAt) ||
    !Number.isSafeInteger(expiresAt) ||
    closeoutAt % trialMinuteMs !== 0 ||
    expiresAt % trialMinuteMs !== 0 ||
    closeoutAt < earliest ||
    expiresAt < closeoutAt + offset ||
    Math.floor(closeoutAt / dayMs) !==
      Math.floor((expiresAt + 2 * offset + trialStartDelayMs) / dayMs)
  )
    throw Error('INVALID_SUPERVISOR_CLOSEOUT');
  ticks.push(
    { at: closeoutAt, phase: 'stop', slot: 0 },
    { at: expiresAt, phase: 'stop', slot: 0 },
    { at: expiresAt + offset, phase: 'stop', slot: 0 },
    { at: expiresAt + 2 * offset, phase: 'stop', slot: 0 },
  );
  return ticks;
}

export function scheduleSeed(
  db: D1Database,
  slots: readonly number[],
  generation: number,
  closeoutAt: number,
  expiresAt: number,
  crons: Readonly<Record<string, string>>,
  splitMeter: boolean | 'usage' | 'structural' = false,
) {
  const ticks = supervisorTicks(
    slots,
    generation,
    closeoutAt,
    expiresAt,
    splitMeter,
  );
  if (Object.keys(crons).length !== ticks.length)
    throw Error('INVALID_SUPERVISOR_CRON');
  const rows = ticks.map(({ at, phase, slot }) => {
    const cron = crons[at];
    if (typeof cron !== 'string' || !cron.trim() || cron.length > 256)
      throw Error('INVALID_SUPERVISOR_CRON');
    return [at, cron, phase, slot];
  });
  // As with campaign slots, one bound JSON value keeps setup within D1's parameter limit.
  const insert = db
    .prepare(`INSERT INTO r10c_supervisor_ticks(at,cron,phase,slot)
      SELECT json_extract(value,'$[0]'),
        CASE WHEN EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1 AND opens_at=?2 AND closeout_at=?3
        AND expires_at=?4 AND stopped=1 AND stopped_at IS NULL) THEN json_extract(value,'$[1]') END,
        json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?1)`)
    .bind(JSON.stringify(rows), generation, closeoutAt, expiresAt);
  return { insert, count: rows.length };
}

/** Prepare the private trial schedule before enabling its generation. */
export async function installSchedule(
  db: D1Database,
  slots: readonly number[],
  generation: number,
  closeoutAt: number,
  expiresAt: number,
  crons: Readonly<Record<string, string>>,
  splitMeter: boolean | 'usage' | 'structural' = false,
) {
  const { insert, count } = scheduleSeed(
    db,
    slots,
    generation,
    closeoutAt,
    expiresAt,
    crons,
    splitMeter,
  );
  const statements = [
    db.prepare(`CREATE TABLE r10c_supervisor_ticks (
      at INTEGER PRIMARY KEY, cron TEXT NOT NULL, phase TEXT NOT NULL, slot INTEGER NOT NULL)`),
    insert,
  ];
  for (const operation of ['UPDATE', 'DELETE', 'INSERT']) {
    statements.push(
      db.prepare(`CREATE TRIGGER r10c_schedule_${generation}_${operation}
      BEFORE ${operation} ON r10c_supervisor_ticks BEGIN SELECT RAISE(ABORT,'sealed schedule'); END`),
    );
  }
  const results = await db.batch(statements);
  if (results[1]?.meta.changes !== count) throw Error('SCHEDULE_NOT_INSTALLED');
}
