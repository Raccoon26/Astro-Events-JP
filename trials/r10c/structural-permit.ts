import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import type { AccountReading } from './campaign';
import {
  verifyControlInvocation,
  verifyControlInvocations,
} from './invocations';
import {
  DeferredSlot,
  recordDeferral,
  transientCollectionResult,
} from './slot-recovery';
import { controlTickMs, trialCollectionMs, trialStartDelayMs } from './timing';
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
  const [started, usage, prior] = await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO r10c_supervisor_meter(slot,generation,account,started_at)
      SELECT s.at,c.opens_at,?4,?2 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=?3
      WHERE ${active} AND s.claimed_at IS NULL AND s.supervised_at IS NULL
      RETURNING slot`)
      .bind(generation, now, slot, account),
    db
      .prepare(`SELECT phase,started_at,recorded_at,payload FROM r10c_supervisor_usage
      WHERE slot=?1 AND generation=?2 AND account=?3 AND recorded_at IS NOT NULL LIMIT 10`)
      .bind(slot, generation, account),
    db
      .prepare(`SELECT p.at,p.claimed_at,p.settled_at,m.profile_payload AS deferred,r.result,q.capture_id
        FROM r10c_campaign_slots p LEFT JOIN r10c_supervisor_meter m ON m.slot=p.at AND m.generation=?2 AND m.account=?3
        LEFT JOIN r10br4_result r ON r.slot=p.at LEFT JOIN r10br4_quarantine q ON q.capture_id=r.capture_id
        WHERE p.ordinal<(SELECT ordinal FROM r10c_campaign_slots WHERE at=?1) AND p.claimed_at IS NOT NULL
        ORDER BY p.ordinal DESC LIMIT 1`)
      .bind(slot, generation, account),
  ]);
  if (!started?.results.length) return false;
  const previous = prior?.results[0] as
    | {
        at: number;
        claimed_at: number;
        settled_at: number | null;
        deferred: string | null;
        result: string | null;
        capture_id: string | null;
      }
    | undefined;
  const { reading, ticks, oldestAt } = combineStructuralEvidence(
    (usage?.results ?? []) as {
      phase: StructuralPhase;
      started_at: number;
      recorded_at: number;
      payload: string;
    }[],
    slot,
  );
  if (previous) {
    if (now < previous.claimed_at + trialCollectionMs)
      throw new DeferredSlot('metrics', 'PREVIOUS_LEASE_ACTIVE');
    if (previous.result === 'signed-quarantine' && !previous.capture_id)
      throw Error('QUARANTINE_INTEGRITY');
    if (
      previous.result &&
      previous.result !== 'signed-quarantine' &&
      !transientCollectionResult(previous.result)
    )
      throw Error('PREVIOUS_COLLECTION_UNSAFE');
    if (!previous.deferred && previous.settled_at !== null) {
      try {
        if (
          !(await verifyControlInvocation(
            analytics,
            version,
            previous.at + controlTickMs,
            previous.settled_at,
            true,
          ))
        )
          throw Error('PREVIOUS_SETTLEMENT_EVIDENCE_INVALID');
      } catch (error) {
        if (!(error instanceof DeferredSlot)) throw error;
        await recordDeferral(
          db,
          generation,
          previous.at,
          clock(),
          error.reason,
        );
      }
    } else if (!previous.deferred) {
      // The old read-only collection lease has expired. Preserve its used
      // reservation and any quarantine. The new slot uses its own approval.
      await recordDeferral(db, generation, previous.at, clock(), 'metrics');
    }
  }
  const valid = await verifyControlInvocations(analytics, version, ticks, true);
  const verifiedAt = clock();
  if (!valid) throw Error('STRUCTURAL_EVIDENCE_INVALID');
  if (
    verifiedAt >= slot ||
    verifiedAt - (slot - controlTickMs) > trialStartDelayMs
  )
    throw new DeferredSlot('metrics', 'STRUCTURAL_EVIDENCE_EXPIRED');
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
  if (!permit?.payload && permit?.recorded_at == null)
    throw new DeferredSlot('metrics', 'STRUCTURAL_PERMIT_UNAVAILABLE');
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
      true,
    ))
  )
    throw Error('STRUCTURAL_PERMIT_UNAVAILABLE');
  const { reading, oldestAt } = JSON.parse(permit.payload) as {
    reading: AccountReading;
    oldestAt: number;
  };
  // Keep the previous maximum age at claim, in addition to 15 minutes at sampling.
  const latest = clock();
  if (!Number.isSafeInteger(oldestAt) || oldestAt > latest)
    throw Error('STRUCTURAL_STORAGE_INVALID');
  if (latest - oldestAt > 20 * 60_000)
    throw new DeferredSlot('storage', 'STRUCTURAL_STORAGE_EXPIRED');
  const { dispatchProtectedSlot } = await import('./dispatch');
  return dispatchProtectedSlot(db, queue, slot, reading, clock, {
    generation,
    verifiedAt: permit.recorded_at,
    payload: permit.payload,
  });
}
