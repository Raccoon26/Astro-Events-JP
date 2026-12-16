import {
  type InvocationEvidence,
  type SettlementFence,
  settleCampaignSlot,
} from './campaign';
import { DeferredSlot } from './slot-recovery';
import { trialCollectionMs, trialStartDelayMs } from './timing';

const roster = [
  ['astro-r10br2-trial', 'cron', ['cron']],
  ['astro-r10br5-processor', 'queue', ['robots', 'rss', 'sign', 'quarantine']],
  ['astro-r10br2-fixture', 'fetch', ['fixture-robots', 'fixture-rss']],
] as const;
type Worker = (typeof roster)[number][0];
export type InvocationVersions = Readonly<Record<Worker, string>>;

type Row = {
  scriptName: string;
  scriptVersion: string;
  invocationType: string;
  timestamp: string;
  cpuTimeUs: number;
  startupCpuTimeUs: number;
  sampleInterval: number;
  status: string;
};

function unixSecond(timestamp: string) {
  // The immutable Analytics SQL query uses UTC. Its DateTime column is
  // formatted without an offset and has second granularity.
  return typeof timestamp === 'string' &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timestamp)
    ? Date.parse(`${timestamp.replace(' ', 'T')}Z`)
    : NaN;
}

function metric(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function officialInvocations(
  rows: readonly Row[],
  versions: InvocationVersions,
  startedAt: number,
  completedAt: number,
  scheduledAt = startedAt,
): InvocationEvidence[] | null {
  if (
    rows.length !== 7 ||
    !metric(startedAt) ||
    !metric(completedAt) ||
    !metric(scheduledAt) ||
    scheduledAt > startedAt ||
    startedAt - scheduledAt > trialStartDelayMs ||
    completedAt < startedAt ||
    completedAt - startedAt > trialCollectionMs
  )
    return null;
  const first = Math.floor(startedAt / 1000) * 1000;
  // The supervisor starts before it checks account usage and claims collection.
  const cronFirst = Math.floor(scheduledAt / 1000) * 1000;
  const last = Math.floor(completedAt / 1000) * 1000;
  const evidence: InvocationEvidence[] = [];
  for (const [name, kind, phases] of roster) {
    const version = versions[name];
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version))
      return null;
    const entries = rows
      .filter((row) => row.scriptName === name)
      .map((row) => ({ row, at: unixSecond(row.timestamp) }))
      .sort((a, b) => a.at - b.at);
    if (entries.length !== phases.length) return null;
    let prior = (kind === 'cron' ? cronFirst : first) - 1000;
    for (const [index, { row, at }] of entries.entries()) {
      const phase = phases[index];
      if (
        !phase ||
        !Number.isFinite(at) ||
        at <= prior ||
        (kind === 'cron' && at > first) ||
        at > last ||
        row.scriptVersion !== version ||
        row.invocationType !== kind ||
        row.sampleInterval !== 1 ||
        !metric(row.cpuTimeUs) ||
        !metric(row.startupCpuTimeUs) ||
        typeof row.status !== 'string' ||
        !row.status
      )
        return null;
      prior = at;
      evidence.push({
        phase,
        cpuUs: row.cpuTimeUs,
        startupUs: row.startupCpuTimeUs,
        requests: 1,
        status: row.status === 'success' ? 'ok' : 'error',
      });
    }
  }
  return evidence;
}

const invocationQuery = `SELECT timestamp,scriptName,scriptVersion,invocationType,status,
  cpuTimeUs,startupCpuTimeUs,sampleInterval FROM events.workersInvocations
  WHERE timestamp >= $start AND timestamp < $end AND scriptName IN
  ('astro-r10br2-trial','astro-r10br5-processor','astro-r10br2-fixture')
  ORDER BY timestamp LIMIT 8`;

/** Attribute a separate control invocation to its reserved, disjoint UTC window. */
export async function verifyControlInvocation(
  analytics: Pick<AnalyticsSQLBinding, 'query'>,
  version: string,
  scheduledAt: number,
  recordedAt: number,
  recoverable = false,
) {
  return verifyControlInvocations(
    analytics,
    version,
    [[scheduledAt, recordedAt]],
    recoverable,
  );
}

/** The window includes only the fenced ticks that precede a single slot. */
export async function verifyControlInvocations(
  analytics: Pick<AnalyticsSQLBinding, 'query'>,
  version: string,
  ticks: readonly (readonly [number, number])[],
  recoverable = false,
) {
  if (
    ticks.length < 1 ||
    ticks.length > 9 ||
    ticks.some(
      ([scheduledAt, recordedAt], index) =>
        !metric(scheduledAt) ||
        !metric(recordedAt) ||
        recordedAt < scheduledAt ||
        recordedAt - scheduledAt > trialStartDelayMs ||
        (index > 0 && scheduledAt - ticks[index - 1]![0] <= trialStartDelayMs),
    ) ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version)
  )
    return false;
  let result: AnalyticsSQLResult<Row>;
  try {
    result = await analytics.query<Row>({
      query: `SELECT timestamp,scriptName,scriptVersion,invocationType,status,
      cpuTimeUs,startupCpuTimeUs,sampleInterval FROM events.workersInvocations
      WHERE timestamp >= $start AND timestamp < $end
      AND scriptName='astro-r10br2-trial' AND invocationType='cron'
      ORDER BY timestamp LIMIT ${ticks.length + 1}`,
      params: {
        start: new Date(ticks[0]![0]).toISOString(),
        end: new Date(
          ticks[ticks.length - 1]![0] + trialStartDelayMs + 1000,
        ).toISOString(),
      },
    });
  } catch (error) {
    if (recoverable)
      throw new DeferredSlot('metrics', 'INVOCATION_EVIDENCE_UNAVAILABLE');
    throw error;
  }
  if (
    recoverable &&
    Array.isArray(result?.data) &&
    result.rows === result.data.length &&
    result.rows < ticks.length
  ) {
    if (
      !result.data.every(
        (row) =>
          row.scriptVersion === version &&
          row.scriptName === 'astro-r10br2-trial' &&
          row.invocationType === 'cron' &&
          row.sampleInterval === 1,
      )
    )
      return false;
    throw new DeferredSlot('metrics', 'INVOCATION_EVIDENCE_UNAVAILABLE');
  }
  if (result?.rows !== ticks.length || result.data?.length !== ticks.length)
    return false;
  const exact = ticks.every(([scheduledAt, recordedAt], index) => {
    const row = result.data[index];
    if (!row) return false;
    const at = unixSecond(row.timestamp);
    return (
      at >= scheduledAt &&
      at <= recordedAt &&
      row.scriptName === 'astro-r10br2-trial' &&
      row.scriptVersion === version &&
      row.invocationType === 'cron' &&
      row.sampleInterval === 1 &&
      metric(row.startupCpuTimeUs) &&
      metric(row.cpuTimeUs)
    );
  });
  if (!exact) return false;
  if (
    recoverable &&
    result.data.some(
      (row) => row.cpuTimeUs > 10_000 || row.status === 'exceededCpu',
    )
  )
    throw new DeferredSlot('cpu', 'INVOCATION_CPU_LIMIT');
  return result.data.every(
    (row) => row.status === 'success' && row.cpuTimeUs <= 10_000,
  );
}

/** The caller supplies timestamps and build from the verified trial D1 receipt. */
export async function settleFromAnalytics(
  db: D1Database,
  analytics: Pick<AnalyticsSQLBinding, 'query'>,
  now: number,
  receipt: {
    scheduledAt: number;
    startedAt: number;
    completedAt: number;
    build: string;
    verifiedQuarantine: boolean;
    fence?: SettlementFence;
  },
  versions: InvocationVersions,
  settlementClock?: () => number,
) {
  const { scheduledAt, startedAt, completedAt, build, verifiedQuarantine } =
    receipt;
  if (
    ![scheduledAt, startedAt, completedAt, now].every(metric) ||
    startedAt < scheduledAt ||
    startedAt - scheduledAt > trialStartDelayMs ||
    completedAt < startedAt ||
    completedAt > now ||
    completedAt - startedAt > trialCollectionMs ||
    completedAt >= 8.64e15 - 1000
  )
    return false;
  let result: AnalyticsSQLResult<Row>;
  try {
    result = await analytics.query<Row>({
      query: invocationQuery,
      params: {
        start: new Date(Math.floor(scheduledAt / 1000) * 1000).toISOString(),
        end: new Date(
          Math.floor(completedAt / 1000) * 1000 + 1000,
        ).toISOString(),
      },
    });
  } catch {
    if (receipt.fence?.recoverable)
      throw new DeferredSlot('metrics', 'SETTLEMENT_EVIDENCE_UNAVAILABLE');
    return false;
  }
  if (
    receipt.fence?.recoverable &&
    Array.isArray(result?.data) &&
    result.rows === result.data.length &&
    result.rows < 7
  )
    throw new DeferredSlot('metrics', 'SETTLEMENT_EVIDENCE_UNAVAILABLE');
  if (result?.rows !== 7 || !Array.isArray(result.data)) return false;
  const invocations = officialInvocations(
    result.data,
    versions,
    startedAt,
    completedAt,
    scheduledAt,
  );
  if (!invocations) return false;
  if (
    receipt.fence?.recoverable &&
    (invocations.some((row) => row.cpuUs > 10_000) ||
      result.data.some((row) => row.status === 'exceededCpu'))
  )
    throw new DeferredSlot('cpu', 'COLLECTION_CPU_LIMIT');
  const at = settlementClock?.() ?? now;
  if (receipt.fence && (at < now || at > receipt.fence.deadline)) {
    if (receipt.fence.recoverable && at >= now)
      throw new DeferredSlot('metrics', 'SETTLEMENT_EXPIRED');
    return false;
  }
  return settleCampaignSlot(db, at, {
    scheduledAt,
    build,
    invocations,
    verifiedQuarantine,
    ...(receipt.fence ? { fence: receipt.fence } : {}),
  });
}

export async function settlePredecessor(
  ordinal: number,
  db: D1Database,
  analytics: Pick<AnalyticsSQLBinding, 'query'>,
  versions: Readonly<Record<'br6' | 'r10c', InvocationVersions>>,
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
