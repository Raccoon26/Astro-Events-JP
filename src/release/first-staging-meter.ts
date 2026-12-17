import { WorkerEntrypoint } from 'cloudflare:workers';
import {
  readAccountQueueOperations,
  readTrialCronShard,
  readTrialPlan,
  readTrialRoster,
  readTrialUsagePart,
} from '../../trials/r10c/account-meter';
import type { AccountObservation } from '../operations/policy';
import { firstAccount, firstStagingDb } from './first-operation';

type MeterEnv = Parameters<typeof readTrialPlan>[1];
export interface FirstStagingIdentity {
  FIRST_STAGING_ACCOUNT?: string;
  FIRST_STAGING_DATABASE_ID?: string;
  FIRST_STAGING_MODE?: string;
  COLLECTION_ENABLED?: string;
  NOTIFICATIONS_ENABLED?: string;
}

export function firstStagingEnabled(env: FirstStagingIdentity) {
  return (
    env.FIRST_STAGING_MODE === 'operator' &&
    env.FIRST_STAGING_ACCOUNT === firstAccount &&
    env.FIRST_STAGING_DATABASE_ID === firstStagingDb &&
    env.COLLECTION_ENABLED === 'false' &&
    env.NOTIFICATIONS_ENABLED === 'false'
  );
}

const stagingWorker = 'astro-events-jp-staging';
const trialWorkers = [
  'astro-r10br2-trial',
  'astro-r10br5-processor',
  'astro-r10br2-fixture',
] as const;
const utc = (at: number) => new Date(at).toISOString().slice(0, 10);

interface MeterBindings extends FirstStagingIdentity, Partial<MeterEnv> {
  FIRST_STAGING_D1_COUNT?: string;
  FIRST_STAGING_VERSION?: { id: string };
}

export class FirstStagingMeter extends WorkerEntrypoint<MeterBindings> {
  #setup() {
    const { ANALYTICS_SQL, R10C_READ, R10C_OBS } = this.env;
    const dbCount = Number(this.env.FIRST_STAGING_D1_COUNT);
    if (
      !firstStagingEnabled(this.env) ||
      !ANALYTICS_SQL ||
      !R10C_READ ||
      !R10C_OBS ||
      !Number.isSafeInteger(dbCount) ||
      dbCount < 1 ||
      dbCount > 100
    )
      throw Error('FIRST_STAGING_METER_BINDINGS');
    return {
      env: { ANALYTICS_SQL, R10C_READ, R10C_OBS },
      // The account-only methods do not query a Queue or create Queue work.
      scope: { db: firstStagingDb, dbCount },
    };
  }

  plan() {
    const { env, scope } = this.#setup();
    return readTrialPlan(scope, env);
  }

  roster() {
    const { env, scope } = this.#setup();
    return readTrialRoster(scope, env);
  }

  cron(names: string[], shard: 'cron-a' | 'cron-b') {
    if (shard !== 'cron-a' && shard !== 'cron-b')
      throw Error('FIRST_STAGING_CRON_SHARD');
    const { env, scope } = this.#setup();
    return readTrialCronShard(
      scope,
      env,
      names,
      shard,
      Date.now,
      fetch,
      trialWorkers,
    );
  }

  traffic() {
    const { env, scope } = this.#setup();
    return readTrialUsagePart('traffic', scope, env);
  }

  d1() {
    const { env, scope } = this.#setup();
    return readTrialUsagePart('d1', scope, env);
  }

  storage() {
    const { env, scope } = this.#setup();
    return readTrialUsagePart(
      'storage',
      scope,
      env,
      Date.now,
      fetch,
      true,
      true,
    );
  }

  queueUsage() {
    return readAccountQueueOperations(this.#setup().env);
  }

  /** Candidate-scoped history. The provider's limit still applies to each new invocation. */
  async cpu() {
    const { env } = this.#setup();
    const version = this.env.FIRST_STAGING_VERSION?.id;
    if (
      !version ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version)
    )
      throw Error('FIRST_STAGING_VERSION');
    const measuredAt = Date.now();
    const result = await env.ANALYTICS_SQL.query<{
      cpuTimeUs: number;
      sampleInterval: number;
      status: string;
    }>({
      query: `SELECT cpuTimeUs,sampleInterval,status
        FROM events.workersInvocations WHERE timestamp >= $start AND timestamp < $end
        AND scriptName='${stagingWorker}' AND scriptVersion='${version}' LIMIT 129`,
      params: {
        start: new Date(
          Math.max(
            Date.parse(`${utc(measuredAt)}T00:00:00Z`),
            measuredAt - 900_000,
          ),
        ).toISOString(),
        end: new Date(measuredAt).toISOString(),
      },
    });
    if (
      !Array.isArray(result.data) ||
      result.rows !== result.data.length ||
      !result.rows ||
      result.rows > 128 ||
      result.data.some(
        (row) =>
          row.sampleInterval !== 1 ||
          row.status !== 'success' ||
          !Number.isSafeInteger(row.cpuTimeUs) ||
          row.cpuTimeUs < 0 ||
          row.cpuTimeUs > 10_000,
      )
    )
      throw Error('FIRST_STAGING_CPU_UNVERIFIED');
    return {
      measuredAt,
      maximumUs: Math.max(...result.data.map((row) => row.cpuTimeUs)),
    };
  }
}

export type FirstStagingMeterBinding = Pick<
  FirstStagingMeter,
  | 'plan'
  | 'roster'
  | 'cron'
  | 'traffic'
  | 'd1'
  | 'storage'
  | 'queueUsage'
  | 'cpu'
>;

export async function observeFirstStaging(
  meter: FirstStagingMeterBinding,
  clock = Date.now,
): Promise<AccountObservation> {
  // Serial provider reads where needed to preserve the Free connection ceiling.
  const roster = await meter.roster();
  if (!roster.roster.includes(stagingWorker))
    throw Error('FIRST_STAGING_ROSTER');
  const cronA = await meter.cron(roster.roster, 'cron-a');
  const cronB = await meter.cron(roster.roster, 'cron-b');
  const [anchor, plan] = await Promise.all([meter.roster(), meter.plan()]);
  const [traffic, d1] = await Promise.all([meter.traffic(), meter.d1()]);
  const [storage, queue, cpu] = await Promise.all([
    meter.storage(),
    meter.queueUsage(),
    meter.cpu(),
  ]);
  const now = clock();
  const receipts = [
    roster.measuredAt,
    anchor.measuredAt,
    cronA.measuredAt,
    cronB.measuredAt,
    plan.measuredAt,
    traffic.measuredAt,
    d1.measuredAt,
    storage.measuredAt,
    queue.measuredAt,
    cpu.measuredAt,
  ];
  const oldest = Math.min(...receipts);
  const rosterKey = roster.roster.join(',');
  if (
    rosterKey !== anchor.roster.join(',') ||
    rosterKey !== cronA.rosterKey ||
    rosterKey !== cronB.rosterKey ||
    plan.plan !== 'free' ||
    receipts.some((at) => !Number.isSafeInteger(at) || at > now) ||
    now - oldest > 60_000 ||
    utc(oldest) !== utc(now) ||
    storage.oldestAt === undefined ||
    !Number.isSafeInteger(storage.oldestAt) ||
    storage.oldestAt > now ||
    now - storage.oldestAt > 900_000 ||
    !Number.isSafeInteger(queue.queueOps) ||
    queue.queueOps < 0 ||
    queue.queueOps >= 8_000 ||
    !Number.isSafeInteger(cpu.maximumUs) ||
    cpu.maximumUs < 0 ||
    cpu.maximumUs > 10_000
  )
    throw Error('FIRST_STAGING_METRICS_UNVERIFIED');
  return {
    plan: plan.plan,
    provenance: 'cloudflare',
    checkedAt: new Date(oldest).toISOString(),
    cronTriggers: cronA.cron + cronB.cron,
    requests: traffic.requests,
    reads: d1.reads,
    writes: d1.writes,
    databaseBytes: storage.accountDbBytes,
    projectDatabaseBytes: storage.projectDbBytes,
    telemetry: traffic.telemetryBytes,
    telemetryUnit: 'bytes',
    cpuP99Ms: null,
  };
}
