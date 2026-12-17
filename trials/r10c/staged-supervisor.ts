import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import type { AccountProfile } from './account-meter';
import { type AccountReading, stopCampaign } from './campaign';
import type { InvocationVersions } from './invocations';
import {
  DeferredSlot,
  recordDeferral,
  transientCollectionResult,
} from './slot-recovery';
import { structuralOffsets, trialMinuteMs, trialStartDelayMs } from './timing';
import type {
  StructuralPhase,
  StructuralReader,
  UsageEvidence,
  UsagePhase,
  UsageReader,
} from './usage-receipts';

const offset = 3 * trialMinuteMs;
const dayMs = 24 * 60 * trialMinuteMs;
const maxMeasurementMs = 12_000;

type Input = {
  db: D1Database;
  queue?: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;
  analytics: Pick<AnalyticsSQLBinding, 'query'>;
  versions: Readonly<Record<'br6' | 'r10c', InvocationVersions>>;
  readAccount?(): Promise<
    AccountReading | Omit<AccountReading, 'plan' | 'cron'>
  >;
  readUsage?: UsageReader;
  readStructural?: StructuralReader;
  readProfile?(): Promise<AccountProfile>;
  shutdown(): Promise<'prepared' | 'verified' | 'unverified' | 'ineligible'>;
  closeoutProbe?: boolean;
  meterProbe?: boolean;
};

const open =
  'stopped=0 AND stopped_at IS NULL AND opens_at=?1 AND expires_at>?2';
const campaignMeter = {
  control: 'r10c_campaign_control',
  slots: 'r10c_campaign_slots',
  ticks: 'r10c_supervisor_ticks',
  receipt: 'r10c_supervisor_meter',
};
const probeMeter = {
  control: 'r10c_meter_probe_control',
  slots: 'r10c_meter_probe_slots',
  ticks: 'r10c_meter_probe_ticks',
  receipt: 'r10c_meter_probe_receipts',
};
const usageProbe = {
  control: 'r10c_d1_final_probe_control',
  slots: 'r10c_d1_final_probe_slots',
  ticks: 'r10c_d1_final_probe_ticks',
  receipt: 'r10c_d1_final_probe_receipts',
};

async function profile(
  input: Input,
  generation: number,
  scheduledAt: number,
  slot: number,
  clock: () => number,
  tables: typeof campaignMeter,
) {
  if (!input.readProfile) throw Error('PROFILE_NOT_CONFIGURED');
  const started = clock();
  const permit = await input.db
    .prepare(`INSERT OR IGNORE INTO ${tables.receipt}
    (slot,generation,account,started_at,profile_started_at)
    SELECT s.at,c.opens_at,?4,0,?2 FROM ${tables.control} c
    JOIN ${tables.slots} s ON s.at=?3 WHERE c.id=1 AND ${open}
    AND c.opens_at<=?2 AND s.claimed_at IS NULL AND s.supervised_at IS NULL
    RETURNING slot`)
    .bind(generation, started, slot, planEvidence.accountId)
    .first();
  if (!permit) return false;
  const reading = await input.readProfile();
  const at = clock();
  if (
    reading.measuredAt < started ||
    reading.measuredAt > at ||
    at - started >= maxMeasurementMs ||
    at - scheduledAt > trialStartDelayMs
  )
    throw Error('PROFILE_EXPIRED');
  const result = await input.db
    .prepare(`UPDATE ${tables.receipt} SET profile_at=?5,profile_payload=?6
    WHERE generation=?1 AND profile_started_at=?2 AND slot=?3 AND account=?4
      AND started_at=0 AND profile_at IS NULL
      AND EXISTS(SELECT 1 FROM ${tables.control} WHERE id=1
        AND stopped=0 AND stopped_at IS NULL AND opens_at=?1 AND expires_at>?5)`)
    .bind(
      generation,
      started,
      slot,
      planEvidence.accountId,
      at,
      JSON.stringify(reading),
    )
    .run();
  return result.meta.changes === 1;
}

async function meter(
  input: Input,
  generation: number,
  scheduledAt: number,
  slot: number,
  clock: () => number,
  tables: typeof campaignMeter,
) {
  if (!input.readAccount || input.readUsage)
    throw Error('LEGACY_METER_DISABLED');
  const startedAt = clock();
  const permit = input.readProfile
    ? await input.db
        .prepare(`UPDATE ${tables.receipt} SET started_at=?2
      WHERE generation=?1 AND slot=?3 AND account=?4 AND started_at=0
        AND profile_at IS NOT NULL AND profile_at<?2
        AND EXISTS(SELECT 1 FROM ${tables.control} WHERE id=1 AND ${open})
        AND EXISTS(SELECT 1 FROM ${tables.slots} WHERE at=?3 AND claimed_at IS NULL AND supervised_at IS NULL)
      RETURNING slot, profile_started_at, profile_at, profile_payload`)
        .bind(generation, startedAt, slot, planEvidence.accountId)
        .first<{
          slot: number;
          profile_started_at: number;
          profile_at: number;
          profile_payload: string;
        }>()
    : await input.db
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
  let configuration: AccountProfile | undefined;
  if (input.readProfile) {
    if (!('profile_payload' in permit)) throw Error('PROFILE_MISSING');
    const row = permit as {
      profile_payload: string;
      profile_at: number;
      profile_started_at: number;
    };
    configuration = JSON.parse(row.profile_payload);
    const configTick = slot - 2 * offset;
    if (
      !configuration ||
      configuration.plan !== 'free' ||
      !Number.isSafeInteger(configuration.cron) ||
      configuration.cron < 0 ||
      !Number.isSafeInteger(configuration.measuredAt) ||
      configuration.measuredAt < row.profile_started_at ||
      configuration.measuredAt > row.profile_at ||
      row.profile_started_at < configTick ||
      row.profile_at - configTick > trialStartDelayMs ||
      Math.floor(configuration.measuredAt / dayMs) !== Math.floor(slot / dayMs)
    )
      throw Error('PROFILE_STALE');
    const { verifyControlInvocation } = await import('./invocations');
    if (
      !(await verifyControlInvocation(
        input.analytics,
        input.versions.r10c['astro-r10br2-trial'],
        configTick,
        row.profile_started_at,
      ))
    )
      throw Error('PROFILE_OFFICIAL_EVIDENCE_UNAVAILABLE');
  }
  const measured = await input.readAccount();
  const reading = (
    configuration
      ? { ...measured, plan: configuration.plan, cron: configuration.cron }
      : measured
  ) as AccountReading;
  const recordedAt = clock();
  if (
    !freshReading(reading, startedAt, recordedAt, slot, recordedAt) ||
    recordedAt - scheduledAt > trialStartDelayMs
  )
    throw Error('METER_EXPIRED');
  const result = await input.db
    .prepare(`UPDATE ${tables.receipt} SET recorded_at=?5,payload=?6
    WHERE slot=?3 AND generation=?1 AND account=?4 AND started_at=?2 AND recorded_at IS NULL
    AND EXISTS(SELECT 1 FROM ${tables.control} WHERE id=1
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
  const { db, analytics, versions, queue } = input;
  if (!queue) throw Error('QUEUE_NOT_CONFIGURED');
  const now = clock();
  const ready = await db
    .prepare(`UPDATE r10c_campaign_slots SET supervised_at=?2
      WHERE at=?3 AND supervised_at IS NULL AND claimed_at IS NULL
      AND EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1 AND ${open})
      RETURNING ordinal, ${
        input.readUsage
          ? `(
        SELECT json_object('started_at',m.profile_started_at,'recorded_at',m.profile_at,
          'reading',json(m.profile_payload),'previous_at',p.at,'previous_settled',p.settled_at,
          'parts',(SELECT json_group_array(json_object('phase',u.phase,'started_at',u.started_at,
            'recorded_at',u.recorded_at,'reading',json(u.payload))) FROM r10c_supervisor_usage u
            WHERE u.generation=?1 AND u.slot=?3 AND u.account=?4 AND u.recorded_at IS NOT NULL))
        FROM r10c_supervisor_meter m LEFT JOIN r10c_campaign_slots p
          ON p.ordinal=r10c_campaign_slots.ordinal-1
        WHERE m.generation=?1 AND m.slot=?3 AND m.account=?4 AND m.profile_at IS NOT NULL
      )`
          : `(
        SELECT json_object('started_at',m.started_at,'recorded_at',m.recorded_at,
          'reading',json(m.payload),'previous_at',p.at,'previous_settled',p.settled_at)
        FROM r10c_supervisor_meter m LEFT JOIN r10c_campaign_slots p
          ON p.ordinal=r10c_campaign_slots.ordinal-1
        WHERE m.generation=?1 AND m.slot=?3 AND m.account=?4 AND m.recorded_at IS NOT NULL
      )`
      } AS evidence`)
    .bind(generation, now, slot, planEvidence.accountId)
    .first<{ ordinal: number; evidence: string | null }>();
  if (!ready) return false;
  if (ready.evidence === null) throw Error('METER_MISSING');
  if (input.readUsage) {
    const receipt = JSON.parse(ready.evidence) as UsageEvidence & {
      previous_at: number | null;
      previous_settled: number | null;
    };
    const { combineUsageEvidence } = await import('./usage-receipts');
    const { reading, ticks } = combineUsageEvidence(receipt, slot, now);
    const { verifyControlInvocations, verifyControlInvocation } = await import(
      './invocations'
    );
    const version = versions.r10c['astro-r10br2-trial'];
    const [meterOk, predecessorOk] = await Promise.all([
      verifyControlInvocations(analytics, version, ticks),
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
    if (!meterOk || !predecessorOk || clock() - slot > trialStartDelayMs)
      throw Error('CONTROL_EVIDENCE_UNAVAILABLE');
    const { dispatchProtectedSlot } = await import('./dispatch');
    return dispatchProtectedSlot(db, queue, slot, reading, clock, 'staged');
  }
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
  // A terminal wake never needs the collection or analytics modules.
  const { verifyControlInvocation } = await import('./invocations');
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
  const { dispatchProtectedSlot } = await import('./dispatch');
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
  return dispatchProtectedSlot(db, queue, slot, reading, clock, 'staged');
}

/** Each tick runs in its own Scheduled invocation. No external effects after a terminal latch. */
export async function superviseStagedTick(
  event: Pick<ScheduledController, 'cron' | 'scheduledTime'>,
  generation: number,
  input: Input,
  clock = Date.now,
) {
  const now = clock();
  const reported = event.scheduledTime;
  if (
    !event.cron ||
    !Number.isSafeInteger(reported) ||
    reported <= 0 ||
    reported > now ||
    now - reported > trialStartDelayMs ||
    now < generation
  )
    return 'ignored';
  // At most three minute-aligned rows can fall in the inclusive arrival window.
  // Count ambiguous matches before checking the current time, just as at preparation.
  const tables = input.meterProbe
    ? input.readUsage
      ? usageProbe
      : probeMeter
    : campaignMeter;
  const controlTable = input.closeoutProbe
    ? 'r10c_closeout_probe_control'
    : tables.control;
  const tickTable = input.closeoutProbe
    ? 'r10c_closeout_probe_ticks'
    : tables.ticks;
  const { results } = await input.db
    .prepare(`SELECT t.at,t.slot,t.phase,c.expires_at,c.stopped,c.stopped_at,c.closeout_at${
      input.readStructural && !input.meterProbe
        ? `,
      EXISTS(SELECT 1 FROM r10c_supervisor_meter m WHERE m.slot=t.slot AND m.generation=c.opens_at
        AND m.profile_payload GLOB 'deferred:*') AS deferred`
        : ''
    }
    FROM ${controlTable} c JOIN ${tickTable} t
    ON t.at BETWEEN ?1 AND ?2 AND t.cron=?3 WHERE c.id=1 AND c.opens_at=?4 LIMIT 2`)
    .bind(reported - trialStartDelayMs, reported, event.cron, generation)
    .all<{
      at: number;
      slot: number;
      phase:
        | 'profile'
        | 'claim'
        | 'meter'
        | 'settle'
        | 'stop'
        | 'verify'
        | StructuralPhase;
      expires_at: number;
      stopped: number;
      stopped_at: number | null;
      closeout_at: number | null;
      deferred?: number;
    }>();
  const tick = results[0];
  if (results.length !== 1 || !tick || now - tick.at > trialStartDelayMs)
    return 'ignored';
  const at = tick.at;
  const control = tick;
  const usagePhase =
    tick.phase === 'traffic' ||
    tick.phase === 'queue' ||
    tick.phase === 'storage' ||
    tick.phase === 'd1';
  if (
    input.closeoutProbe &&
    (tick.phase !== 'stop' ||
      tick.slot !== 0 ||
      control.stopped !== 1 ||
      control.stopped_at === null ||
      now >= control.expires_at)
  )
    return 'ignored';
  if (
    input.meterProbe &&
    (control.stopped_at !== null ||
      (input.readStructural
        ? !Object.hasOwn(structuralOffsets, tick.phase)
        : input.readUsage
          ? tick.phase !== 'd1' && tick.phase !== 'storage'
          : tick.phase !== 'profile' && tick.phase !== 'meter'))
  )
    return 'ignored';
  if (control.stopped_at !== null) return input.shutdown();
  if (control.stopped !== 0) return 'ignored';
  if (now >= control.expires_at || tick.phase === 'stop') {
    if (now < control.expires_at && at !== control.closeout_at)
      return 'ignored';
    if (input.meterProbe) return 'ignored';
    await stopCampaign(input.db, clock(), generation);
    return 'stopped';
  }
  if (tick.deferred) return 'deferred';
  try {
    if (input.readStructural && Object.hasOwn(structuralOffsets, tick.phase)) {
      const phase = tick.phase as StructuralPhase;
      const { writeUsageReceipt, usageTables, usageProbeTables } = await import(
        './usage-receipts'
      );
      return (await writeUsageReceipt(
        input.db,
        input.meterProbe ? usageProbeTables : usageTables,
        (part) => input.readStructural!(part, tick.slot),
        phase,
        generation,
        tick.slot,
        at,
        clock,
        structuralOffsets[phase],
      ))
        ? 'metered'
        : 'ignored';
    }
    if (usagePhase) {
      if (!input.readUsage) throw Error('USAGE_READER_MISSING');
      const { writeUsageReceipt, usageTables, usageProbeTables } = await import(
        './usage-receipts'
      );
      return (await writeUsageReceipt(
        input.db,
        input.meterProbe ? usageProbeTables : usageTables,
        input.readUsage,
        tick.phase as UsagePhase,
        generation,
        tick.slot,
        at,
        clock,
      ))
        ? 'metered'
        : 'ignored';
    }
    if (tick.phase === 'profile')
      return (await profile(input, generation, at, tick.slot, clock, tables))
        ? 'profiled'
        : 'ignored';
    if (tick.phase === 'meter')
      return (await meter(input, generation, at, tick.slot, clock, tables))
        ? 'metered'
        : 'ignored';
    if (tick.phase === 'claim')
      if (input.readStructural) {
        if (!input.queue) throw Error('QUEUE_NOT_CONFIGURED');
        const { claimStructuralPermit } = await import('./structural-permit');
        return (await claimStructuralPermit(
          {
            db: input.db,
            analytics: input.analytics,
            version: input.versions.r10c['astro-r10br2-trial'],
            generation,
            slot: tick.slot,
            clock,
          },
          input.queue,
        ))
          ? 'claimed'
          : 'ignored';
      } else {
        return (await claim(input, generation, tick.slot, clock))
          ? 'claimed'
          : 'ignored';
      }
    if (tick.phase === 'verify' && input.readStructural) {
      const { verifyStructuralPermit } = await import('./structural-permit');
      return (await verifyStructuralPermit({
        db: input.db,
        analytics: input.analytics,
        version: input.versions.r10c['astro-r10br2-trial'],
        generation,
        slot: tick.slot,
        clock,
      }))
        ? 'verified'
        : 'ignored';
    }
    const current = await input.db
      .prepare(`UPDATE r10c_supervisor_meter
      SET settlement_started_at=?2 WHERE slot=?3 AND generation=?1
      AND settlement_started_at IS NULL
      AND EXISTS (SELECT 1 FROM r10c_campaign_control WHERE id=1 AND ${open})
      AND EXISTS (SELECT 1 FROM r10c_campaign_slots WHERE at=?3 AND claimed_at IS NOT NULL AND settled_at IS NULL)
      RETURNING (SELECT json_object('claimedAt',s.claimed_at,'build',s.build,'variant',s.variant,
        'completedAt',r.completed_at,'result',r.result,'final',s.ordinal=(SELECT MAX(ordinal) FROM r10c_campaign_slots))
        FROM r10c_campaign_slots s LEFT JOIN r10br4_result r ON r.slot=s.at WHERE s.at=?3) AS proof`)
      .bind(generation, now, tick.slot)
      .first<{ proof: string | null }>();
    if (!current?.proof) return 'ignored';
    const { claimedAt, completedAt, build, variant, result, final } =
      JSON.parse(current.proof) as {
        claimedAt: number;
        completedAt: number | null;
        build: string;
        variant: 'br6' | 'r10c';
        result: string | null;
        final: number;
      };
    const { settleFromAnalytics } = await import('./invocations');
    if (input.readStructural) {
      if (result === null)
        throw new DeferredSlot('metrics', 'COLLECTION_RESULT_UNAVAILABLE');
      if (transientCollectionResult(result))
        throw new DeferredSlot('network', 'COLLECTION_TEMPORARY_FAILURE');
    }
    if (
      completedAt === null ||
      result !== 'signed-quarantine' ||
      !(await settleFromAnalytics(
        input.db,
        input.analytics,
        clock(),
        {
          scheduledAt: tick.slot,
          startedAt: claimedAt,
          completedAt,
          build,
          verifiedQuarantine: true,
          fence: {
            generation,
            claimedAt,
            final: final === 1,
            deadline: at + trialStartDelayMs,
            recoverable: Boolean(input.readStructural),
          },
        },
        input.versions[variant],
        clock,
      )) ||
      clock() - at > trialStartDelayMs
    )
      throw Error('SETTLEMENT_UNAVAILABLE');
    return 'settled';
  } catch (error) {
    if (
      input.readStructural &&
      !input.meterProbe &&
      error instanceof DeferredSlot
    ) {
      if (
        !(await recordDeferral(
          input.db,
          generation,
          tick.slot,
          clock(),
          error.reason,
        ))
      )
        return 'deferred';
    }
    if (input.meterProbe) {
      await input.db
        .prepare(`UPDATE ${tables.control} SET stopped=1, stopped_at=?
          WHERE id=1 AND opens_at=? AND stopped_at IS NULL`)
        .bind(clock(), generation)
        .run();
    } else await stopCampaign(input.db, clock(), generation);
    return 'stopped';
  }
}
