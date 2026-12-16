import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { AccountProfile, UsageParts } from './account-meter';
import type { AccountReading } from './campaign';
import { isWorkerRoster } from './cron-roster';
import { DeferredSlot } from './slot-recovery';
import {
  splitProfileOffset,
  structuralOffsets,
  trialStartDelayMs,
  usageOffsets,
} from './timing';

export type UsagePhase = keyof UsageParts;
export type UsageReader = <K extends UsagePhase>(
  phase: K,
) => Promise<UsageParts[K]>;
type StructuralParts = UsageParts & {
  roster: { measuredAt: number; roster: string[] };
  'roster-check': { measuredAt: number; roster: string[] };
  plan: Pick<AccountProfile, 'plan' | 'measuredAt'>;
  'cron-a': Pick<AccountProfile, 'cron' | 'measuredAt'> & { rosterKey: string };
  'cron-b': Pick<AccountProfile, 'cron' | 'measuredAt'> & { rosterKey: string };
};
export type StructuralPhase = keyof StructuralParts;
export type StructuralReader = (
  phase: StructuralPhase,
  slot: number,
) => Promise<StructuralParts[StructuralPhase]>;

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

export async function writeUsageReceipt<K extends StructuralPhase>(
  db: D1Database,
  tables: typeof usageTables,
  read: (phase: K) => Promise<StructuralParts[K]>,
  phase: K,
  generation: number,
  slot: number,
  at: number,
  clock: () => number,
  expectedOffset: number = usageOffsets[phase as UsagePhase],
) {
  const start = clock();
  if (
    at !== slot - expectedOffset ||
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
  if (end - start >= 12_000 || end > at + trialStartDelayMs)
    throw new DeferredSlot('metrics', 'USAGE_EXPIRED');
  if (!validReading(reading, at, start, end)) throw Error('USAGE_INVALID');
  const result = await db
    .prepare(`UPDATE ${tables.receipt} SET recorded_at=?6,payload=?7
    WHERE slot=?1 AND phase=?2 AND generation=?3 AND account=?4 AND started_at=?5 AND recorded_at IS NULL
    AND EXISTS(SELECT 1 FROM ${tables.control} WHERE id=1 AND opens_at=?3 AND expires_at>?6 AND stopped=0 AND stopped_at IS NULL)`)
    .bind(...args, end, JSON.stringify(reading))
    .run();
  return result.meta.changes === 1;
}

export async function loadStructuralRoster(
  db: D1Database,
  generation: number,
  slot: number,
) {
  const row = await db
    .prepare(`SELECT started_at,recorded_at,payload FROM r10c_supervisor_usage
    WHERE slot=? AND phase='roster' AND generation=? AND account=? AND recorded_at IS NOT NULL`)
    .bind(slot, generation, planEvidence.accountId)
    .first<{ started_at: number; recorded_at: number; payload: string }>();
  if (!row) throw new DeferredSlot('metrics', 'ROSTER_RECEIPT_MISSING');
  const reading = JSON.parse(row.payload) as StructuralParts['roster'];
  if (
    !validReading(
      reading,
      slot - structuralOffsets.roster,
      row.started_at,
      row.recorded_at,
    ) ||
    !isWorkerRoster(reading.roster)
  )
    throw Error('ROSTER_RECEIPT_INVALID');
  return reading.roster;
}

export function combineStructuralEvidence(
  rows: readonly {
    phase: StructuralPhase;
    started_at: number;
    recorded_at: number;
    payload: string;
  }[],
  slot: number,
) {
  const entries = new Map(rows.map((row) => [row.phase, row]));
  if (rows.length < 9 && entries.size === rows.length)
    throw new DeferredSlot('metrics', 'STRUCTURAL_EVIDENCE_MISSING');
  if (rows.length !== 9 || entries.size !== 9)
    throw Error('STRUCTURAL_EVIDENCE_INVALID');
  const ticks: [number, number][] = [];
  function part<K extends StructuralPhase>(phase: K): StructuralParts[K] {
    const row = entries.get(phase);
    const at = slot - structuralOffsets[phase];
    if (!row || row.recorded_at >= slot || utcDay(at) !== utcDay(slot))
      throw Error('STRUCTURAL_EVIDENCE_MISSING');
    const reading: StructuralParts[K] = JSON.parse(row.payload);
    if (!validReading(reading, at, row.started_at, row.recorded_at))
      throw Error('STRUCTURAL_EVIDENCE_STALE');
    ticks.push([at, row.started_at]);
    return reading;
  }
  const { roster } = part('roster');
  const first = part('cron-a');
  const second = part('cron-b');
  const { roster: checkedRoster } = part('roster-check');
  const rosterKey = isWorkerRoster(roster) ? roster.join(',') : null;
  if (
    !rosterKey ||
    !isWorkerRoster(checkedRoster) ||
    checkedRoster.join(',') !== rosterKey ||
    first.rosterKey !== rosterKey ||
    second.rosterKey !== rosterKey ||
    !count(first.cron) ||
    !count(second.cron)
  )
    throw Error('WORKER_ROSTER_CHANGED');
  const cron = first.cron + second.cron;
  const { plan } = part('plan');
  const { requests, telemetryBytes } = part('traffic');
  const { queueOps, queueBacklog } = part('queue');
  const { reads, writes, measuredAt } = part('d1');
  const {
    accountDbBytes,
    projectDbBytes,
    trialDbBytes,
    oldestAt,
    measuredAt: storageAt,
  } = part('storage');
  if (
    plan !== 'free' ||
    ![
      cron,
      requests,
      telemetryBytes,
      queueOps,
      queueBacklog,
      reads,
      writes,
      accountDbBytes,
      projectDbBytes,
      trialDbBytes,
    ].every(count) ||
    !count(oldestAt) ||
    oldestAt > storageAt ||
    storageAt - oldestAt > 15 * 60_000
  )
    throw Error('STRUCTURAL_EVIDENCE_INVALID');
  const reading: AccountReading = {
    plan,
    cron,
    requests,
    telemetryBytes,
    queueOps,
    queueBacklog,
    reads,
    writes,
    measuredAt,
    accountDbBytes,
    projectDbBytes,
    trialDbBytes,
  };
  return { reading, ticks, oldestAt };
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
