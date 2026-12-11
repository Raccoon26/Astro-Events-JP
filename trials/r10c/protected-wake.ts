import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import { type AccountReading, stopCampaign } from './campaign';
import { shutdownStoppedTrial } from './control-plane';
import { type InvocationVersions, settleFromAnalytics } from './invocations';
import { dispatchProtectedSlot, sealClosedCampaign } from './protected-trial';
import { trialMinuteMs, trialStartDelayMs } from './timing';

type WakeInput = {
  db: D1Database;
  queue: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;
  analytics: Pick<AnalyticsSQLBinding, 'query'>;
  versions: Readonly<Record<'br6' | 'r10c', InvocationVersions>>;
  readAccount(): Promise<AccountReading>;
};

/** The pilot Worker accepts exactly three collection slots and one closeout. */
export async function superviseProtectedPilot(
  scheduledAt: number,
  input: WakeInput & { editorToken: string },
  clock = Date.now,
  fetcher = fetch,
) {
  if (
    !Number.isSafeInteger(scheduledAt) ||
    scheduledAt <= 0 ||
    scheduledAt % trialMinuteMs !== 0 ||
    scheduledAt > clock()
  )
    return { authorized: false, shutdown: 'ineligible' as const };
  const pilot = await input.db
    .prepare(`SELECT closeout_at FROM r10c_campaign_control WHERE id=1 AND closeout_at IS NOT NULL
      AND (SELECT MAX(ordinal) FROM r10c_campaign_slots)=3`)
    .first<{ closeout_at: number }>();
  if (!pilot) return { authorized: false, shutdown: 'ineligible' as const };
  const result =
    scheduledAt === pilot.closeout_at
      ? await closeoutProtectedTrial(scheduledAt, input, clock)
      : await wakeProtectedTrial(scheduledAt, input, clock);
  const shutdown = await shutdownStoppedTrial(
    input.db,
    input.editorToken,
    clock,
    fetcher,
  );
  return { authorized: true, result, shutdown };
}

/**
 * A manifest's separately reserved closeout invocation verifies the final
 * slot and seals the campaign. It cannot claim a collection slot or send.
 */
export async function closeoutProtectedTrial(
  scheduledAt: number,
  { db, analytics, versions }: Pick<WakeInput, 'db' | 'analytics' | 'versions'>,
  clock = Date.now,
): Promise<'settled' | 'stopped' | 'ignored'> {
  const now = clock();
  if (!Number.isSafeInteger(scheduledAt) || scheduledAt > now) return 'ignored';
  if (await sealClosedCampaign(db, now)) return 'stopped';
  const closeout = await db
    .prepare(`UPDATE r10c_campaign_control SET closeout_claimed_at=?2
      WHERE id=1 AND closeout_at=?1 AND closeout_claimed_at IS NULL
      AND stopped=0 AND stopped_at IS NULL AND opens_at<=?2 AND expires_at>?2
      RETURNING (SELECT MAX(ordinal) FROM r10c_campaign_slots) AS ordinal`)
    .bind(scheduledAt, now)
    .first<{ ordinal: number }>();
  if (!closeout) return 'ignored';

  let settled = false;
  try {
    if (now - scheduledAt <= trialStartDelayMs)
      settled = await settlePredecessor(
        closeout.ordinal,
        db,
        analytics,
        versions,
        clock,
      );
  } catch {
    settled = false;
  } finally {
    await stopCampaign(db, clock());
  }
  return settled ? 'settled' : 'stopped';
}

/** One bounded decision for a scheduled slot. A failed reading cannot become a retry loop. */
export async function wakeProtectedTrial(
  scheduledAt: number,
  { db, queue, analytics, versions, readAccount }: WakeInput,
  clock = Date.now,
) {
  const now = clock();
  if (
    !Number.isSafeInteger(scheduledAt) ||
    scheduledAt <= 0 ||
    scheduledAt % trialMinuteMs !== 0 ||
    scheduledAt > now
  )
    return false;
  if (await sealClosedCampaign(db, now)) return false;
  const due = await db
    .prepare(`UPDATE r10c_campaign_slots SET supervised_at=?2
      WHERE at=?1 AND supervised_at IS NULL AND claimed_at IS NULL AND EXISTS (
        SELECT 1 FROM r10c_campaign_control WHERE id=1 AND stopped=0 AND stopped_at IS NULL
          AND opens_at<=?2 AND expires_at>?2
      ) RETURNING ordinal`)
    .bind(scheduledAt, now)
    .first<{ ordinal: number }>();
  if (!due) return false;

  try {
    if (now - scheduledAt > trialStartDelayMs) throw Error('MISSED_TRIAL_SLOT');
    if (
      due.ordinal > 1 &&
      !(await settlePredecessor(
        due.ordinal - 1,
        db,
        analytics,
        versions,
        clock,
      ))
    )
      throw Error('TRIAL_EVIDENCE_UNAVAILABLE');
    const account = await readAccount();
    if (clock() - scheduledAt > trialStartDelayMs)
      throw Error('MISSED_TRIAL_SLOT');
    return await dispatchProtectedSlot(db, queue, scheduledAt, account, clock);
  } catch {
    await stopCampaign(db, clock());
    return false;
  }
}

async function settlePredecessor(
  ordinal: number,
  db: D1Database,
  analytics: WakeInput['analytics'],
  versions: WakeInput['versions'],
  clock: () => number,
) {
  // This result is written only by the signed quarantine stage on the trial DB.
  const previous = await db
    .prepare(`SELECT s.at,s.claimed_at,s.settled_at,s.build,s.variant,r.completed_at,r.result
      FROM r10c_campaign_slots s LEFT JOIN r10br4_result r ON r.slot=s.at
      WHERE s.ordinal=?`)
    .bind(ordinal)
    .first<{
      at: number;
      claimed_at: number | null;
      settled_at: number | null;
      build: string;
      variant: 'r10c' | 'br6';
      completed_at: number | null;
      result: string | null;
    }>();
  if (!previous) return false;
  if (previous.settled_at !== null) return true;
  if (
    previous.claimed_at === null ||
    previous.completed_at === null ||
    previous.result !== 'signed-quarantine'
  )
    return false;
  return settleFromAnalytics(
    db,
    analytics,
    clock(),
    {
      scheduledAt: previous.at,
      startedAt: previous.claimed_at,
      completedAt: previous.completed_at,
      build: previous.build,
      verifiedQuarantine: true,
    },
    versions[previous.variant],
  );
}
