import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { AccountProfile, UsageParts } from './account-meter';
import type { AccountReading } from './campaign';
import { splitProfileOffset, trialStartDelayMs, usageOffsets } from './timing';

export type UsagePhase = keyof UsageParts;
export type UsageReader = <K extends UsagePhase>(
  phase: K,
) => Promise<UsageParts[K]>;

export const usageTables = {
  control: 'r10c_campaign_control',
  slots: 'r10c_campaign_slots',
  ticks: 'r10c_supervisor_ticks',
  receipt: 'r10c_supervisor_usage',
};

export const usageProbeTables = {
  control: 'r10c_d1_final_probe_control',
  slots: 'r10c_d1_final_probe_slots',
  ticks: 'r10c_d1_final_probe_ticks',
  receipt: 'r10c_d1_final_probe_receipts',
};

const utcDay = (at: number) => Math.floor(at / 86_400_000);
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function validReading(
  reading: { measuredAt: number },
  at: number,
  start: number,
  end: number,
) {
  return (
    count(start) &&
    count(end) &&
    count(reading?.measuredAt) &&
    start >= at &&
    end <= at + trialStartDelayMs &&
    reading.measuredAt >= start &&
    reading.measuredAt <= end &&
    end - start < 12_000 &&
    utcDay(at) === utcDay(reading.measuredAt)
  );
}

export async function writeUsageReceipt(
  db: D1Database,
  tables: typeof usageTables,
  read: UsageReader,
  phase: UsagePhase,
  generation: number,
  slot: number,
  at: number,
  clock: () => number,
) {
  const start = clock();
  if (
    at !== slot - usageOffsets[phase] ||
    utcDay(at) !== utcDay(slot) ||
    start < at ||
    start - at > trialStartDelayMs
  )
    throw Error('USAGE_TICK_INVALID');
  const args = [
    slot,
    phase,
    generation,
    planEvidence.accountId,
    start,
  ] as const;
  const permit = await db
    .prepare(`INSERT OR IGNORE INTO ${tables.receipt}
    (slot,phase,generation,account,started_at)
    SELECT s.at,?2,c.opens_at,?4,?5 FROM ${tables.slots} s, ${tables.control} c
    WHERE s.at=?1 AND s.claimed_at IS NULL AND s.supervised_at IS NULL AND c.id=1
    AND c.opens_at=?3 AND c.opens_at<=?5 AND c.expires_at>?5 AND c.stopped=0 AND c.stopped_at IS NULL
    RETURNING slot`)
    .bind(...args)
    .first();
  if (!permit) return false;
  const reading = await read(phase);
  const end = clock();
  if (!validReading(reading, at, start, end)) throw Error('USAGE_EXPIRED');
  const result = await db
    .prepare(`UPDATE ${tables.receipt} SET recorded_at=?6,payload=?7
    WHERE slot=?1 AND phase=?2 AND generation=?3 AND account=?4 AND started_at=?5 AND recorded_at IS NULL
    AND EXISTS(SELECT 1 FROM ${tables.control} WHERE id=1 AND opens_at=?3 AND expires_at>?6 AND stopped=0 AND stopped_at IS NULL)`)
    .bind(...args, end, JSON.stringify(reading))
    .run();
  return result.meta.changes === 1;
}

type PartRow = {
  phase: UsagePhase;
  started_at: number;
  recorded_at: number;
  reading: UsageParts[UsagePhase];
};

export type UsageEvidence = {
  started_at: number;
  recorded_at: number;
  reading: AccountProfile;
  parts: PartRow[];
};

export function combineUsageEvidence(
  receipt: UsageEvidence,
  slot: number,
  now: number,
) {
  const profileAt = slot - splitProfileOffset;
  const profile = receipt.reading;
  if (
    now < slot ||
    now - slot > trialStartDelayMs ||
    utcDay(profileAt) !== utcDay(slot) ||
    utcDay(now) !== utcDay(slot) ||
    receipt.recorded_at >= slot ||
    !validReading(
      profile,
      profileAt,
      receipt.started_at,
      receipt.recorded_at,
    ) ||
    profile.plan !== 'free' ||
    !count(profile.cron) ||
    !Array.isArray(receipt.parts) ||
    receipt.parts.length !== 4
  )
    throw Error('PROFILE_OR_USAGE_STALE');
  const ticks: [number, number][] = [[profileAt, receipt.started_at]];
  function part<K extends UsagePhase>(phase: K) {
    const row = receipt.parts.find((candidate) => candidate.phase === phase);
    const at = slot - usageOffsets[phase];
    if (
      !row ||
      row.recorded_at >= slot ||
      !validReading(row.reading, at, row.started_at, row.recorded_at)
    )
      throw Error('USAGE_RECEIPT_MISSING');
    ticks.push([at, row.started_at]);
    return row.reading as UsageParts[K];
  }
  const { requests, telemetryBytes } = part('traffic');
  const { queueOps, queueBacklog } = part('queue');
  const { measuredAt, reads, writes } = part('d1');
  const { accountDbBytes, projectDbBytes, trialDbBytes } = part('storage');
  if (
    ![
      requests,
      telemetryBytes,
      queueOps,
      queueBacklog,
      reads,
      writes,
      accountDbBytes,
      projectDbBytes,
      trialDbBytes,
    ].every(count)
  )
    throw Error('USAGE_RECEIPT_INVALID');
  const reading: AccountReading = {
    plan: profile.plan,
    cron: profile.cron,
    measuredAt,
    requests,
    telemetryBytes,
    queueOps,
    queueBacklog,
    reads,
    writes,
    accountDbBytes,
    projectDbBytes,
    trialDbBytes,
  };
  return { reading, ticks };
}
