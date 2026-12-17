import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { AccountReading } from './campaign';
import { isWorkerRoster, maxMeteredWorkers } from './cron-roster';
import { DeferredSlot } from './slot-recovery';

const root = `https://api.cloudflare.com/client/v4/accounts/${planEvidence.accountId}`;
const queryWindow = ' WHERE timestamp >= $start AND timestamp < $end';
const storageLookback = 900_000;
const trialStorageLimit = 32_000_000;
const projectStopBytes = 320_000_000;
// The profile can have two other REST reads in flight on Workers Free.
const scheduleReadConcurrency = 4;
const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const counter = (n: number) => Number.isSafeInteger(n) && n >= 0;
const uuid = (s: string) =>
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);

type MeterEnv = {
  ANALYTICS_SQL: Pick<AnalyticsSQLBinding, 'query'>;
  R10C_READ: string;
  R10C_OBS: string;
};
type Scope = { db: string; queue?: string; dbCount: number };
type Params = { start: string; end: string };

function requireValue(condition: unknown, stage: string): asserts condition {
  if (!condition) throw Error(stage);
}

async function get<T>(path: string, token: string, fetcher: typeof fetch) {
  const response = await providerFetch(fetcher, root + path, {
    redirect: 'manual',
    signal: AbortSignal.timeout(4_000),
    headers: { Authorization: `Bearer ${token}` },
  });
  requireValue(response.status === 200 && !response.redirected, 'control-http');
  const envelope: {
    success: boolean;
    result: T;
    result_info?: { total_pages?: number };
  } = await response.json();
  requireValue(
    envelope.success === true && (envelope.result_info?.total_pages ?? 1) === 1,
    'control-envelope',
  );
  return envelope.result;
}

async function providerFetch(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
) {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException &&
        ['TimeoutError', 'AbortError'].includes(error.name))
    )
      throw new DeferredSlot('network', 'provider-network');
    throw error;
  }
  if (response.status === 401 || response.status === 403)
    throw new DeferredSlot('auth', 'control-http');
  if ([408, 429, 500, 502, 503, 504].includes(response.status))
    throw new DeferredSlot('network', 'control-http');
  return response;
}

async function meterQuery<T extends Record<string, unknown>>(
  env: MeterEnv,
  query: string,
  params: Params,
) {
  try {
    return await env.ANALYTICS_SQL.query<T>({ query, params });
  } catch {
    throw new DeferredSlot('metrics', 'provider-analytics');
  }
}

async function one<T extends Record<string, unknown>>(
  env: MeterEnv,
  text: string,
  params: Params,
) {
  const result = await meterQuery<T>(env, text + queryWindow, params);
  if (result?.rows === 0 && result.data?.length === 0)
    throw new DeferredSlot('metrics', 'aggregate-missing');
  requireValue(
    result.rows === 1 && result.data?.length === 1,
    'aggregate-shape',
  );
  const row = result.data[0];
  requireValue(row, 'aggregate-missing');
  return row;
}

async function workerRoster(token: string, fetcher: typeof fetch) {
  const workers = await get<{ id?: unknown }[]>(
    '/workers/scripts?per_page=100',
    token,
    fetcher,
  );
  requireValue(
    Array.isArray(workers) &&
      workers.length > 0 &&
      workers.length <= maxMeteredWorkers,
    'worker-list',
  );
  const names = workers.map((worker) => worker?.id).sort();
  requireValue(isWorkerRoster(names), 'worker-list');
  return names;
}

async function countCrons(
  names: string[],
  token: string,
  fetcher: typeof fetch,
  mustBeInactive: readonly string[] = [],
) {
  let total = 0;
  for (let i = 0; i < names.length; i += scheduleReadConcurrency) {
    const counts = await Promise.all(
      names.slice(i, i + scheduleReadConcurrency).map(async (id) => {
        const result = await get<{ schedules?: unknown[] }>(
          `/workers/scripts/${id}/schedules`,
          token,
          fetcher,
        );
        requireValue(Array.isArray(result?.schedules), 'cron-inventory');
        requireValue(
          !mustBeInactive.includes(id) || result.schedules.length === 0,
          'cron-reservation-overlap',
        );
        return result.schedules.length;
      }),
    );
    for (const count of counts) total += count;
  }
  return total;
}

export async function readAccountQueueOperations(
  env: MeterEnv,
  clock = Date.now,
) {
  const measuredAt = clock();
  const result = await one<{ events: number; operations: number }>(
    env,
    'SELECT count(*) AS events, sum(numBillableOperations) AS operations FROM events.queuesMessages',
    {
      start: `${utcDay(measuredAt)}T00:00:00Z`,
      end: new Date(measuredAt).toISOString(),
    },
  );
  assertFreshProfile(measuredAt, clock());
  requireValue(
    counter(result.events) && counter(result.operations),
    'usage-missing',
  );
  return { measuredAt, queueOps: result.operations };
}

type StorageRow = {
  databaseId: string;
  databaseSizeBytes: number;
  timestamp: string;
  sampleInterval: number;
};

function storageFor(
  rows: readonly StorageRow[],
  now: number,
  scope: Scope,
  includeAge: boolean,
) {
  if (Array.isArray(rows) && !rows.length)
    throw new DeferredSlot('storage', 'storage-coverage');
  requireValue(
    Array.isArray(rows) && rows.length > 0 && rows.length < 120,
    'storage-coverage',
  );
  const seen = new Map<string, number>();
  let oldestAt = now;
  for (const row of rows) {
    const at = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.timestamp)
      ? Date.parse(row.timestamp.replace(' ', 'T') + 'Z')
      : NaN;
    requireValue(
      uuid(row.databaseId) &&
        counter(row.databaseSizeBytes) &&
        row.sampleInterval === 1 &&
        Number.isFinite(at) &&
        at <= now &&
        now - at <= storageLookback,
      'storage-sample',
    );
    if (!seen.has(row.databaseId)) {
      seen.set(row.databaseId, row.databaseSizeBytes);
      oldestAt = Math.min(oldestAt, at);
    }
  }
  const trialDbBytes = seen.get(scope.db);
  if (seen.size < scope.dbCount)
    throw new DeferredSlot('storage', 'storage-inventory');
  requireValue(
    seen.size === scope.dbCount && trialDbBytes !== undefined,
    'storage-inventory',
  );
  const total = [...seen.values()].reduce((sum, size) => sum + size, 0);
  requireValue(
    counter(total) &&
      total + trialStorageLimit < projectStopBytes &&
      trialDbBytes < trialStorageLimit,
    'storage-cap',
  );
  return {
    accountDbBytes: total,
    projectDbBytes: total,
    trialDbBytes,
    ...(includeAge ? { oldestAt } : {}),
  };
}

type Limit = {
  plan: string;
  status: string;
  sample_rate: number;
  limit: { unit: string; daily: number };
};
type Usage = {
  events: number;
  breakdown: { bin: string; count: number; eventSize: number }[];
};
type Subscription = { rate_plan: { id: string; public_name: string } };

export type AccountProfile = Pick<
  AccountReading,
  'plan' | 'cron' | 'measuredAt'
>;
type UsageReading = Omit<AccountReading, 'plan' | 'cron'>;

function verifyScope(scope: Scope) {
  requireValue(
    uuid(scope.db) &&
      (scope.queue === undefined || /^[a-f0-9]{32}$/.test(scope.queue)) &&
      counter(scope.dbCount) &&
      scope.dbCount > 0,
    'account-scope',
  );
}

export async function readTrialProfile(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
): Promise<AccountProfile> {
  const [plan, schedule] = await Promise.all([
    readTrialPlan(scope, env, clock, fetcher),
    readTrialCron(scope, env, clock, fetcher),
  ]);
  return { ...plan, cron: schedule.cron };
}

export async function readTrialCron(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
) {
  verifyScope(scope);
  const measuredAt = clock();
  const names = await workerRoster(env.R10C_READ, fetcher);
  const cron = await countCrons(names, env.R10C_READ, fetcher);
  assertFreshProfile(measuredAt, clock());
  return { measuredAt, cron };
}

export async function readTrialCronShard(
  scope: Scope,
  env: MeterEnv,
  roster: string[],
  shard: 'cron-a' | 'cron-b',
  clock = Date.now,
  fetcher = fetch,
  mustBeInactive: readonly string[] = [],
) {
  verifyScope(scope);
  requireValue(isWorkerRoster(roster), 'worker-list');
  const measuredAt = clock();
  const split = Math.ceil(roster.length / 2);
  const names =
    shard === 'cron-a' ? roster.slice(0, split) : roster.slice(split);
  const cron = await countCrons(names, env.R10C_READ, fetcher, mustBeInactive);
  assertFreshProfile(measuredAt, clock());
  return { measuredAt, cron, rosterKey: roster.join(',') };
}

export async function readTrialRoster(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
) {
  verifyScope(scope);
  const measuredAt = clock();
  const roster = await workerRoster(env.R10C_READ, fetcher);
  assertFreshProfile(measuredAt, clock());
  return { measuredAt, roster };
}

function assertFreshProfile(measuredAt: number, now: number) {
  requireValue(now >= measuredAt, 'meter-clock');
  if (now - measuredAt >= 12_000 || utcDay(measuredAt) !== utcDay(now))
    throw new DeferredSlot('metrics', 'stale-meter');
}

export async function readTrialPlan(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
) {
  verifyScope(scope);
  const measuredAt = clock();
  const [limit, subs] = await Promise.all([
    get<Limit>('/observability/usage/limit', env.R10C_OBS, fetcher),
    get<Subscription[]>('/subscriptions', env.R10C_READ, fetcher),
  ]);
  assertFreshProfile(measuredAt, clock());
  requireValue(
    limit?.plan === 'free' &&
      limit.status === 'normal' &&
      limit.sample_rate === 1 &&
      limit.limit?.unit === 'bytes' &&
      limit.limit.daily === 500_000_000,
    'free-plan',
  );
  requireValue(
    Array.isArray(subs) &&
      subs.every(
        ({ rate_plan: p }) =>
          typeof p?.id === 'string' &&
          (!/workers|d1/i.test(p.id + ' ' + p.public_name) ||
            /free/i.test(p.id + ' ' + p.public_name)),
      ),
    'subscription',
  );
  return { measuredAt, plan: 'free' as const };
}

/** Same UTC day, account-wide totals. Conflicting estimates never lower a reservation. */
export function conservativeD1(
  sql: { reads: number; writes: number },
  dashboard: { reads: number; writes: number },
) {
  requireValue(
    [sql.reads, sql.writes, dashboard.reads, dashboard.writes].every(counter),
    'd1-usage-missing',
  );
  return {
    reads: Math.max(sql.reads, dashboard.reads),
    writes: Math.max(sql.writes, dashboard.writes),
  };
}

async function dashboardD1(day: string, token: string, fetcher: typeof fetch) {
  const res = await providerFetch(
    fetcher,
    'https://api.cloudflare.com/client/v4/graphql',
    {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(4_000),
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query:
          'query($account:string!,$day:Date!){viewer{accounts(filter:{accountTag:$account}){d1AnalyticsAdaptiveGroups(limit:2,filter:{date_geq:$day,date_leq:$day}){dimensions{date}sum{rowsRead rowsWritten}}}}}',
        variables: { account: planEvidence.accountId, day },
      }),
    },
  );
  requireValue(res.status === 200 && !res.redirected, 'd1-dashboard-http');
  const result = await res.json<{
    errors?: unknown[];
    data?: {
      viewer?: {
        accounts?: {
          d1AnalyticsAdaptiveGroups?: {
            dimensions: { date: string };
            sum: { rowsRead: number; rowsWritten: number };
          }[];
        }[];
      };
    };
  }>();
  const accounts = result.data?.viewer?.accounts;
  const entries = accounts?.[0]?.d1AnalyticsAdaptiveGroups;
  if (!result.errors?.length && accounts?.length === 1 && entries?.length === 0)
    throw new DeferredSlot('metrics', 'd1-dashboard-unavailable');
  requireValue(
    !result.errors?.length &&
      accounts?.length === 1 &&
      entries?.length === 1 &&
      entries[0]?.dimensions.date === day &&
      entries[0].sum,
    'd1-dashboard-scope',
  );
  return { reads: entries[0].sum.rowsRead, writes: entries[0].sum.rowsWritten };
}

export type UsageParts = {
  traffic: Pick<UsageReading, 'measuredAt' | 'requests' | 'telemetryBytes'>;
  queue: Pick<UsageReading, 'measuredAt' | 'queueOps' | 'queueBacklog'>;
  d1: Pick<UsageReading, 'measuredAt' | 'reads' | 'writes'>;
  storage: Pick<
    UsageReading,
    'measuredAt' | 'accountDbBytes' | 'projectDbBytes' | 'trialDbBytes'
  > & { oldestAt?: number };
};

export async function readTrialUsagePart<K extends keyof UsageParts>(
  kind: K,
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
  reconcileD1 = true,
  includeStorageAge = false,
): Promise<UsageParts[K]> {
  verifyScope(scope);
  const measuredAt = clock();
  const day = utcDay(measuredAt);
  const start = day + 'T00:00:00Z';
  const end = new Date(measuredAt).toISOString();
  const params = { start, end };
  const reading = await (async (): Promise<UsageParts[keyof UsageParts]> => {
    switch (kind) {
      case 'traffic': {
        const [usage, requests] = await Promise.all([
          get<Usage>(
            `/workers/observability/usage?from=${Date.parse(start)}&to=${measuredAt}&tz=UTC`,
            env.R10C_OBS,
            fetcher,
          ),
          one<{ requests: number }>(
            env,
            'SELECT count(*) AS requests FROM events.workersInvocations',
            params,
          ),
        ]);
        requireValue(
          counter(usage?.events) && Array.isArray(usage?.breakdown),
          'observability',
        );
        let events = 0;
        let size = 0;
        for (const { bin, count, eventSize } of usage.breakdown) {
          requireValue(
            bin?.slice(0, 10) === day &&
              counter(count) &&
              Number.isFinite(eventSize) &&
              eventSize >= 0,
            'observability',
          );
          events += count;
          size += eventSize;
        }
        const bytes = Math.ceil(size);
        requireValue(events === usage.events, 'observability');
        requireValue(
          counter(bytes) && counter(requests.requests),
          'usage-missing',
        );
        return {
          measuredAt,
          requests: requests.requests,
          telemetryBytes: bytes,
        };
      }
      case 'queue': {
        requireValue(scope.queue, 'queue-scope');
        const [queue, operations] = await Promise.all([
          get<{ backlog_count: number }>(
            `/queues/${scope.queue}/metrics`,
            env.R10C_READ,
            fetcher,
          ),
          one<{ events: number; operations: number }>(
            env,
            'SELECT count(*) AS events, sum(numBillableOperations) AS operations FROM events.queuesMessages',
            params,
          ),
        ]);
        requireValue(
          [
            queue?.backlog_count,
            operations.events,
            operations.operations,
          ].every(counter),
          'usage-missing',
        );
        return {
          measuredAt,
          queueOps: operations.operations,
          queueBacklog: queue.backlog_count,
        };
      }
      case 'd1': {
        const [sql, dashboard] = await Promise.all([
          one<{ reads: number; writes: number }>(
            env,
            'SELECT sum(rowsRead) AS reads, sum(rowsWritten) AS writes FROM events.d1Queries',
            params,
          ),
          reconcileD1 ? dashboardD1(day, env.R10C_READ, fetcher) : null,
        ]);
        requireValue(
          counter(sql.reads) && counter(sql.writes),
          'usage-missing',
        );
        return {
          measuredAt,
          ...(dashboard ? conservativeD1(sql, dashboard) : sql),
        };
      }
      case 'storage': {
        const storage = await meterQuery<StorageRow>(
          env,
          'SELECT databaseId,databaseSizeBytes,timestamp,sampleInterval FROM states.d1Storage' +
            queryWindow +
            ' ORDER BY timestamp DESC LIMIT 120',
          {
            start: new Date(measuredAt - storageLookback).toISOString(),
            end,
          },
        );
        requireValue(storage.rows === storage.data?.length, 'storage-count');
        return {
          measuredAt,
          ...storageFor(storage.data, measuredAt, scope, includeStorageAge),
        };
      }
      default:
        throw Error('USAGE_PART_UNKNOWN');
    }
  })();
  const completedAt = clock();
  assertFreshProfile(measuredAt, completedAt);
  return reading as UsageParts[K];
}

// Compatibility helper for isolated fixtures. A live scheduled tick uses one part.
export async function readTrialUsage(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
  reconcileD1 = true,
): Promise<UsageReading> {
  const [traffic, queue, storage, d1] = await Promise.all([
    readTrialUsagePart('traffic', scope, env, clock, fetcher),
    readTrialUsagePart('queue', scope, env, clock, fetcher),
    readTrialUsagePart('storage', scope, env, clock, fetcher),
    readTrialUsagePart('d1', scope, env, clock, fetcher, reconcileD1),
  ]);
  const measuredAt = Math.min(
    traffic.measuredAt,
    queue.measuredAt,
    storage.measuredAt,
    d1.measuredAt,
  );
  requireValue(
    utcDay(measuredAt) === utcDay(clock()) && clock() - measuredAt < 12_000,
    'stale-meter',
  );
  return { ...traffic, ...queue, ...storage, ...d1, measuredAt };
}
/** Retained for the legacy isolated harness. New schedules use separate invocations. */
export async function readTrialAccount(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
): Promise<AccountReading> {
  const [profile, usage] = await Promise.all([
    readTrialProfile(scope, env, clock, fetcher),
    readTrialUsage(scope, env, clock, fetcher, false),
  ]);
  return { ...profile, ...usage };
}
