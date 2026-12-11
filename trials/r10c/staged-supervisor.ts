import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import {
  type AccountReading,
  maxCampaignSlots,
  stopCampaign,
} from './campaign';
import { dispatchProtectedSlot, sealClosedCampaign } from './dispatch';
import {
  type InvocationVersions,
  settlePredecessor,
  verifyControlInvocation,
} from './invocations';
import { resolveTrialTick, trialMinuteMs, trialStartDelayMs } from './timing';

const offset = 3 * trialMinuteMs;
const dayMs = 24 * 60 * trialMinuteMs;
const maxMeasurementMs = 12_000;

type Tick = Readonly<{
  at: number;
  phase: 'meter' | 'claim' | 'settle' | 'stop';
  slot: number;
}>;
type Input = {
  db: D1Database;
  queue: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;
  analytics: Pick<AnalyticsSQLBinding, 'query'>;
  versions: Readonly<Record<'br6' | 'r10c', InvocationVersions>>;
  readAccount(): Promise<AccountReading>;
  shutdown(): Promise<'prepared' | 'verified' | 'unverified' | 'ineligible'>;
};

/** Start-to-start spacing ensures that official event windows remain disjoint. */
export function supervisorTicks(
  slots: readonly number[],
  opensAt: number,
  closeoutAt: number,
  expiresAt: number,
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
  let earliest = opensAt;
  for (const slot of slots) {
    if (
      !Number.isSafeInteger(slot) ||
      slot % trialMinuteMs !== 0 ||
      slot - offset < earliest ||
      Math.floor((slot - offset) / dayMs) !==
        Math.floor((slot + offset + trialStartDelayMs) / dayMs)
    )
      throw Error('INVALID_SUPERVISOR_SLOT');
    ticks.push(
      { at: slot - offset, phase: 'meter', slot },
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

const open =
  'stopped=0 AND stopped_at IS NULL AND opens_at=?1 AND expires_at>?2';

async function meter(
  input: Input,
  generation: number,
  scheduledAt: number,
  slot: number,
  clock: () => number,
) {
  const startedAt = clock();
  const permit = await input.db
    .prepare(`INSERT OR IGNORE INTO r10c_supervisor_meter
    (slot,generation,account,started_at)
    SELECT s.at,c.opens_at,?4,?2 FROM r10c_campaign_control c
    JOIN r10c_campaign_slots s ON s.at=?3 WHERE c.id=1 AND ${open}
    AND c.opens_at<=?2 AND s.claimed_at IS NULL AND s.supervised_at IS NULL
    RETURNING slot`)
    .bind(generation, startedAt, slot, planEvidence.accountId)
    .first();
  if (!permit) return false;
  if (clock() - scheduledAt > trialStartDelayMs) throw Error('METER_EXPIRED');
  const reading = await input.readAccount();
  const recordedAt = clock();
  if (
    !freshReading(reading, startedAt, recordedAt, slot, recordedAt) ||
    recordedAt - scheduledAt > trialStartDelayMs
  )
    throw Error('METER_EXPIRED');
  const result = await input.db
    .prepare(`UPDATE r10c_supervisor_meter SET recorded_at=?5,payload=?6
    WHERE slot=?3 AND generation=?1 AND account=?4 AND started_at=?2 AND recorded_at IS NULL
    AND EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1
      AND stopped=0 AND stopped_at IS NULL AND opens_at=?1 AND expires_at>?5)`)
    .bind(
      generation,
      startedAt,
      slot,
      planEvidence.accountId,
      recordedAt,
      JSON.stringify(reading),
    )
    .run();
  return result.meta.changes === 1;
}

function freshReading(
  reading: AccountReading,
  startedAt: number,
  recordedAt: number,
  slot: number,
  now: number,
) {
  const measured = reading?.measuredAt;
  return (
    reading?.plan === 'free' &&
    Number.isSafeInteger(measured) &&
    measured >= startedAt &&
    measured <= recordedAt &&
    recordedAt <= now &&
    recordedAt - measured < maxMeasurementMs &&
    now - measured <= offset + trialStartDelayMs &&
    Math.floor(measured / dayMs) === Math.floor(slot / dayMs)
  );
}

async function claim(
  input: Input,
  generation: number,
  slot: number,
  clock: () => number,
) {
  const { db, analytics, versions } = input;
  const now = clock();
  const ready = await db
    .prepare(`UPDATE r10c_campaign_slots SET supervised_at=?2
      WHERE at=?3 AND supervised_at IS NULL AND claimed_at IS NULL
      AND EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1 AND ${open})
      RETURNING ordinal, (
        SELECT json_object('started_at',m.started_at,'recorded_at',m.recorded_at,
          'reading',json(m.payload),'previous_at',p.at,'previous_settled',p.settled_at)
        FROM r10c_supervisor_meter m LEFT JOIN r10c_campaign_slots p
          ON p.ordinal=r10c_campaign_slots.ordinal-1
        WHERE m.generation=?1 AND m.slot=?3 AND m.account=?4 AND m.recorded_at IS NOT NULL
      ) AS evidence`)
    .bind(generation, now, slot, planEvidence.accountId)
    .first<{ ordinal: number; evidence: string | null }>();
  if (!ready) return false;
  if (ready.evidence === null) throw Error('METER_MISSING');
  const receipt: {
    started_at: number;
    recorded_at: number;
    reading: AccountReading;
    previous_at: number | null;
    previous_settled: number | null;
  } = JSON.parse(ready.evidence);
  const { reading } = receipt;
  if (
    receipt.started_at < slot - offset ||
    receipt.recorded_at >= slot ||
    !freshReading(
      reading,
      receipt.started_at,
      receipt.recorded_at,
      slot,
      clock(),
    )
  )
    throw Error('METER_STALE');
  const version = versions.r10c['astro-r10br2-trial'];
  const [meterOk, predecessorOk] = await Promise.all([
    verifyControlInvocation(
      analytics,
      version,
      slot - offset,
      receipt.started_at,
    ),
    ready.ordinal === 1 ||
      (receipt.previous_at !== null &&
        receipt.previous_settled !== null &&
        verifyControlInvocation(
          analytics,
          version,
          receipt.previous_at + offset,
          receipt.previous_settled,
        )),
  ]);
  if (
    !meterOk ||
    !predecessorOk ||
    !freshReading(
      reading,
      receipt.started_at,
      receipt.recorded_at,
      slot,
      clock(),
    ) ||
    clock() - slot > trialStartDelayMs
  )
    throw Error('CONTROL_EVIDENCE_UNAVAILABLE');
  return dispatchProtectedSlot(db, input.queue, slot, reading, clock, 'staged');
}

/** Each tick runs in its own Scheduled invocation. No external effects after a terminal latch. */
export async function superviseStagedTick(
  event: Pick<ScheduledController, 'cron' | 'scheduledTime'>,
  declared: Readonly<Record<string, string>>,
  ticks: readonly Tick[],
  generation: number,
  input: Input,
  clock = Date.now,
) {
  const at = resolveTrialTick(event.cron, event.scheduledTime, declared);
  const now = clock();
  const tick = ticks.find((entry) => entry.at === at);
  if (
    !tick ||
    at === null ||
    event.scheduledTime > now ||
    now - at > trialStartDelayMs
  )
    return 'ignored';
  const control = await input.db
    .prepare(`SELECT opens_at,expires_at,stopped,stopped_at,closeout_at
    FROM r10c_campaign_control WHERE id=1`)
    .first<{
      opens_at: number;
      expires_at: number;
      stopped: number;
      stopped_at: number | null;
      closeout_at: number | null;
    }>();
  if (!control || control.opens_at !== generation || now < generation)
    return 'ignored';
  if (control.stopped_at !== null) return input.shutdown();
  if (control.stopped !== 0) return 'ignored';
  if (now >= control.expires_at || tick.phase === 'stop') {
    if (now < control.expires_at && at !== control.closeout_at)
      return 'ignored';
    await stopCampaign(input.db, clock());
    return 'stopped';
  }
  try {
    if (tick.phase === 'meter')
      return (await meter(input, generation, at, tick.slot, clock))
        ? 'metered'
        : 'ignored';
    if (tick.phase === 'claim')
      return (await claim(input, generation, tick.slot, clock))
        ? 'claimed'
        : 'ignored';
    const current = await input.db
      .prepare(`UPDATE r10c_supervisor_meter
      SET settlement_started_at=?2 WHERE slot=?3 AND generation=?1
      AND settlement_started_at IS NULL
      AND EXISTS (SELECT 1 FROM r10c_campaign_control WHERE id=1 AND ${open})
      AND EXISTS (SELECT 1 FROM r10c_campaign_slots WHERE at=?3 AND claimed_at IS NOT NULL AND settled_at IS NULL)
      RETURNING (SELECT ordinal FROM r10c_campaign_slots WHERE at=?3) AS ordinal`)
      .bind(generation, now, tick.slot)
      .first<{ ordinal: number }>();
    if (!current) return 'ignored';
    if (
      !(await settlePredecessor(
        current.ordinal,
        input.db,
        input.analytics,
        input.versions,
        clock,
      )) ||
      clock() - at > trialStartDelayMs
    )
      throw Error('SETTLEMENT_UNAVAILABLE');
    await sealClosedCampaign(input.db, clock());
    return 'settled';
  } catch {
    await stopCampaign(input.db, clock());
    return 'stopped';
  }
}
