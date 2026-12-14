import planEvidence from '../../data/cloudflare-plan-evidence.json';
import type { AccountReading } from './campaign';

const root = `https://api.cloudflare.com/client/v4/accounts/${planEvidence.accountId}`;
const queryWindow = ' WHERE timestamp >= $start AND timestamp < $end';
const storageLookback = 900_000;
const trialStorageLimit = 32_000_000;
const projectStopBytes = 320_000_000;
// Reserve subrequests for the inventory, both plan reads and runtime overhead.
const maxMeteredWorkers = 40;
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
type Scope = { db: string; queue: string; dbCount: number };
type Params = { start: string; end: string };

function requireValue(condition: unknown, stage: string): asserts condition {
  if (!condition) throw Error(stage);
}

async function get<T>(path: string, token: string, fetcher: typeof fetch) {
  const response = await fetcher(root + path, {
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

async function one<T extends Record<string, unknown>>(
  env: MeterEnv,
  text: string,
  params: Params,
) {
  const result = await env.ANALYTICS_SQL.query<T>({
    query: text + queryWindow,
    params,
  });
  requireValue(
    result.rows === 1 && result.data?.length === 1,
    'aggregate-shape',
  );
  const row = result.data[0];
  requireValue(row, 'aggregate-missing');
  return row;
}

async function countCrons(token: string, fetcher: typeof fetch) {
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
  const ids = new Set<string>();
  for (const worker of workers) {
    const id = worker?.id;
    requireValue(
      typeof id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(id) && !ids.has(id),
      'worker-list',
    );
    ids.add(id);
  }
  const names = [...ids];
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
        return result.schedules.length;
      }),
    );
    for (const count of counts) total += count;
  }
  return total;
}

type StorageRow = {
  databaseId: string;
  databaseSizeBytes: number;
  timestamp: string;
  sampleInterval: number;
};

function storageFor(rows: readonly StorageRow[], now: number, scope: Scope) {
  requireValue(
    Array.isArray(rows) && rows.length > 0 && rows.length < 120,
    'storage-coverage',
  );
  const seen = new Map<string, number>();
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
    if (!seen.has(row.databaseId))
      seen.set(row.databaseId, row.databaseSizeBytes);
  }
  const trialDbBytes = seen.get(scope.db);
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
  return { accountDbBytes: total, projectDbBytes: total, trialDbBytes };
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
      /^[a-f0-9]{32}$/.test(scope.queue) &&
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
  verifyScope(scope);
  const measuredAt = clock();
  const [limit, subs, cron] = await Promise.all([
    get<Limit>('/observability/usage/limit', env.R10C_OBS, fetcher),
    get<Subscription[]>('/subscriptions', env.R10C_READ, fetcher),
    countCrons(env.R10C_READ, fetcher),
  ]);
  requireValue(
    clock() - measuredAt < 12_000 && utcDay(measuredAt) === utcDay(clock()),
    'stale-meter',
  );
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
  return { measuredAt, plan: 'free', cron };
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
  const res = await fetcher('https://api.cloudflare.com/client/v4/graphql', {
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
  });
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

export async function readTrialUsage(
  scope: Scope,
  env: MeterEnv,
  clock = Date.now,
  fetcher = fetch,
  reconcileD1 = true,
): Promise<UsageReading> {
  verifyScope(scope);
  const measuredAt = clock();
  const day = utcDay(measuredAt);
  const start = day + 'T00:00:00Z';
  const end = new Date(measuredAt).toISOString();
  const params = { start, end };
  const [usage, queue, requests, d1, operations, storage, dashboard] =
    await Promise.all([
      get<Usage>(
        `/workers/observability/usage?from=${Date.parse(start)}&to=${measuredAt}&tz=UTC`,
        env.R10C_OBS,
        fetcher,
      ),
      get<{ backlog_count: number }>(
        `/queues/${scope.queue}/metrics`,
        env.R10C_READ,
        fetcher,
      ),
      one<{ requests: number }>(
        env,
        'SELECT count(*) AS requests FROM events.workersInvocations',
        params,
      ),
      one<{ reads: number; writes: number }>(
        env,
        'SELECT sum(rowsRead) AS reads, sum(rowsWritten) AS writes FROM events.d1Queries',
        params,
      ),
      one<{ events: number; operations: number }>(
        env,
        'SELECT count(*) AS events, sum(numBillableOperations) AS operations FROM events.queuesMessages',
        params,
      ),
      env.ANALYTICS_SQL.query<StorageRow>({
        query:
          'SELECT databaseId,databaseSizeBytes,timestamp,sampleInterval FROM states.d1Storage' +
          queryWindow +
          ' ORDER BY timestamp DESC LIMIT 120',
        params: {
          start: new Date(measuredAt - storageLookback).toISOString(),
          end,
        },
      }),
      reconcileD1 ? dashboardD1(day, env.R10C_READ, fetcher) : null,
    ]);
  requireValue(
    clock() - measuredAt < 12_000 && day === utcDay(clock()),
    'stale-meter',
  );
  requireValue(
    counter(usage?.events) && Array.isArray(usage?.breakdown),
    'observability',
  );
  let events = 0,
    size = 0;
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
  requireValue(events === usage.events, 'observability');
  const bytes = Math.ceil(size);
  requireValue(
    [
      bytes,
      requests.requests,
      d1.reads,
      d1.writes,
      operations.events,
      operations.operations,
      queue?.backlog_count,
    ].every(counter),
    'usage-missing',
  );
  requireValue(storage.rows === storage.data?.length, 'storage-count');
  return {
    measuredAt,
    requests: requests.requests,
    ...(dashboard ? conservativeD1(d1, dashboard) : d1),
    telemetryBytes: bytes,
    queueOps: operations.operations,
    queueBacklog: queue.backlog_count,
    ...storageFor(storage.data, measuredAt, scope),
  };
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
