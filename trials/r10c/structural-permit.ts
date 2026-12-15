import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import type { AccountReading } from './campaign';
import {
  verifyControlInvocation,
  verifyControlInvocations,
} from './invocations';
import { controlTickMs, trialStartDelayMs } from './timing';
import {
  combineStructuralEvidence,
  type StructuralPhase,
} from './usage-receipts';

type Context = {
  db: D1Database;
  analytics: Pick<AnalyticsSQLBinding, 'query'>;
  version: string;
  generation: number;
  slot: number;
  clock: () => number;
};

const account = planEvidence.accountId;
const active =
  'c.id=1 AND c.opens_at=?1 AND c.stopped_at IS NULL AND c.stopped=0 AND c.expires_at>?2';

/** This scheduled invocation owns evidence verification and never reserves a slot. */
export async function verifyStructuralPermit({
  db,
  analytics,
  version,
  generation,
  slot,
  clock,
}: Context) {
  const now = clock();
  const [started, usage] = await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO r10c_supervisor_meter(slot,generation,account,started_at)
      SELECT s.at,c.opens_at,?4,?2 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=?3
      WHERE ${active} AND s.claimed_at IS NULL AND s.supervised_at IS NULL
      RETURNING (SELECT at FROM r10c_campaign_slots WHERE ordinal=(SELECT ordinal-1 FROM r10c_campaign_slots WHERE at=?3)) AS previous_at,
        (SELECT settled_at FROM r10c_campaign_slots WHERE ordinal=(SELECT ordinal-1 FROM r10c_campaign_slots WHERE at=?3)) AS previous_settled`)
      .bind(generation, now, slot, account),
    db
      .prepare(`SELECT phase,started_at,recorded_at,payload FROM r10c_supervisor_usage
      WHERE slot=?1 AND generation=?2 AND account=?3 AND recorded_at IS NOT NULL LIMIT 10`)
      .bind(slot, generation, account),
  ]);
  const previous = started?.results[0] as
    | { previous_at: number | null; previous_settled: number | null }
    | undefined;
  if (!previous) return false;
  const { reading, ticks, oldestAt } = combineStructuralEvidence(
    (usage?.results ?? []) as {
      phase: StructuralPhase;
      started_at: number;
      recorded_at: number;
      payload: string;
    }[],
    slot,
  );
  const [valid, predecessor] = await Promise.all([
    verifyControlInvocations(analytics, version, ticks),
    previous.previous_at === null ||
      (previous.previous_settled !== null &&
        verifyControlInvocation(
          analytics,
          version,
          previous.previous_at + controlTickMs,
          previous.previous_settled,
        )),
  ]);
  const verifiedAt = clock();
  if (
    !valid ||
    !predecessor ||
    verifiedAt >= slot ||
    verifiedAt - (slot - controlTickMs) > trialStartDelayMs
  )
    throw Error('STRUCTURAL_EVIDENCE_UNAVAILABLE');
  const result = await db
    .prepare(`UPDATE r10c_supervisor_meter SET recorded_at=?2,payload=?5
    WHERE slot=?3 AND generation=?1 AND account=?4 AND started_at=?6 AND recorded_at IS NULL
    AND EXISTS(SELECT 1 FROM r10c_campaign_control c WHERE ${active})`)
    .bind(
      generation,
      verifiedAt,
      slot,
      account,
      JSON.stringify({ reading, oldestAt }),
      now,
    )
    .run();
  return result.meta.changes === 1;
}

/** Recheck the verifier's CPU and atomically consume the same scoped receipt. */
export async function claimStructuralPermit(
  context: Context,
  queue: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>,
) {
  const { db, analytics, version, generation, slot, clock } = context;
  const now = clock();
  const permit = await db
    .prepare(`SELECT m.started_at,m.recorded_at,m.payload,s.claimed_at FROM r10c_campaign_slots s
    JOIN r10c_campaign_control c ON c.opens_at=?1
    LEFT JOIN r10c_supervisor_meter m ON m.slot=s.at AND m.account=?4 AND m.generation=c.opens_at
    WHERE ${active} AND s.at=?3`)
    .bind(generation, now, slot, account)
    .first<{
      started_at: number;
      recorded_at: number | null;
      payload: string | null;
      claimed_at: number | null;
    }>();
  if (permit?.claimed_at != null) return false;
  const scheduled = slot - controlTickMs;
  if (
    !permit?.payload ||
    permit.recorded_at === null ||
    permit.started_at < scheduled ||
    permit.recorded_at < permit.started_at ||
    permit.recorded_at - scheduled > trialStartDelayMs ||
    permit.recorded_at >= slot ||
    !(await verifyControlInvocation(
      analytics,
      version,
      scheduled,
      permit.started_at,
    ))
  )
    throw Error('STRUCTURAL_PERMIT_UNAVAILABLE');
  const { reading, oldestAt } = JSON.parse(permit.payload) as {
    reading: AccountReading;
    oldestAt: number;
  };
  // Keep the previous maximum age at claim, in addition to 15 minutes at sampling.
  const latest = clock();
  if (
    !Number.isSafeInteger(oldestAt) ||
    oldestAt > latest ||
    latest - oldestAt > 20 * 60_000
  )
    throw Error('STRUCTURAL_STORAGE_EXPIRED');
  const { dispatchProtectedSlot } = await import('./dispatch');
  return dispatchProtectedSlot(db, queue, slot, reading, clock, {
    generation,
    verifiedAt: permit.recorded_at,
    payload: permit.payload,
  });
}
