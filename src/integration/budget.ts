import { limits, type UsageObservation } from '../admin/policy';
import { DAILY_BUDGET } from '../budget';

export const budgetSchema = [
  `CREATE TABLE r09_budget_period (
    period TEXT PRIMARY KEY, epoch INTEGER NOT NULL, total TEXT NOT NULL CHECK(json_valid(total))
  )`,
  `CREATE TABLE r09_reservation (
    id TEXT PRIMARY KEY, day TEXT NOT NULL, lane TEXT NOT NULL, amounts TEXT NOT NULL CHECK(json_valid(amounts))
  )`,
] as const;

const ceilings = {
  workerRequests: DAILY_BUDGET.requests,
  d1Reads: DAILY_BUDGET.reads,
  d1Writes: DAILY_BUDGET.writes,
  d1Bytes: DAILY_BUDGET.databaseBytes,
  r2Bytes: limits.r2Bytes,
  r2A: limits.r2A,
  r2B: limits.r2B,
};
type Resources = typeof ceilings;
type Metric = keyof Resources;
const metrics = Object.keys(ceilings) as Metric[];
const monthly = new Set<Metric>(['r2A', 'r2B']);
const persistent = new Set<Metric>(['r2Bytes', 'd1Bytes']);
type Lane = 'events' | 'science' | 'member' | 'delivery' | 'ads' | 'protection';
type Bucket = { period: string; epoch: number; total: string };

function checked(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}
function totals(value: (metric: Metric) => number) {
  return Object.fromEntries(
    metrics.map((metric) => [metric, value(metric)]),
  ) as Resources;
}

export class IntegrationBudget {
  constructor(
    private readonly db: D1Database,
    private readonly observe: () => UsageObservation | undefined,
    private readonly clock: () => number,
  ) {}

  /** Reservations are upper bounds, charged even when a worker crashes. */
  async reserve(id: string, lane: Lane, input: Partial<Resources>) {
    if (
      !/^[a-zA-Z0-9._-]{1,80}$/.test(id) ||
      ![
        'events',
        'science',
        'member',
        'delivery',
        'ads',
        'protection',
      ].includes(lane) ||
      Object.keys(input).some((metric) => !Object.hasOwn(ceilings, metric))
    )
      throw Error('Invalid integration reservation');
    const cost = totals((metric) => input[metric] ?? 0);
    if (!metrics.every((metric) => checked(cost[metric])))
      throw Error('Invalid integration cost');
    const at = this.clock(),
      now = new Date(at).toISOString();
    const day = now.slice(0, 10),
      month = now.slice(0, 7);
    const period = (metric: Metric) =>
      persistent.has(metric) ? 'storage' : monthly.has(metric) ? month : day;
    const param = (sql: string, ...values: unknown[]) =>
      this.db.prepare(sql).bind(...values);
    const encoded = JSON.stringify(cost);
    for (let attempt = 0; attempt < 3; attempt++) {
      const prior = await param(
        'SELECT day,lane,amounts FROM r09_reservation WHERE id=?',
        id,
      ).first<{ day: string; lane: Lane; amounts: string }>();
      if (prior)
        return {
          state:
            prior.day === day &&
            prior.lane === lane &&
            prior.amounts === encoded
              ? 'duplicate'
              : 'conflict',
        } as const;
      const observation = this.observe();
      if (
        observation?.source !== 'synthetic' ||
        !Number.isSafeInteger(observation.checkedAt) ||
        observation.checkedAt > at ||
        at - observation.checkedAt > 900000 ||
        new Date(observation.checkedAt).toISOString().slice(0, 10) !== day ||
        !metrics.every(
          (metric) =>
            checked(observation.account[metric]) &&
            checked(observation.reserved[metric]),
        ) ||
        !Number.isFinite(observation.account.workerCpuMs) ||
        !Number.isFinite(observation.reserved.workerCpuMs) ||
        observation.account.workerCpuMs < 0 ||
        observation.reserved.workerCpuMs < 0
      )
        return { state: 'unavailable' } as const;
      const critical = lane === 'protection' || lane === 'events';
      if (
        observation.account.workerCpuMs + observation.reserved.workerCpuMs >=
        (critical ? 10 : 8)
      )
        return { state: 'limited', metric: 'workerCpuMs' } as const;
      const buckets = (
        await param(
          'SELECT period,epoch,total FROM r09_budget_period WHERE period IN (?,?,?)',
          day,
          month,
          'storage',
        ).all<Bucket>()
      ).results;
      const allocated = new Map(
        buckets.map((row) => [row.period, JSON.parse(row.total) as Resources]),
      );
      for (const metric of metrics) {
        // Reserve the existing event allocation plus an independent protection band.
        // The observation must include committed use from other account projects.
        const floor =
          metric === 'd1Reads' ? 784800 : metric === 'd1Writes' ? 33280 : 0;
        const reserved = Math.max(observation.reserved[metric], floor);
        const spent =
          observation.account[metric] +
          reserved +
          (allocated.get(period(metric))?.[metric] ?? 0) +
          cost[metric];
        const admission = ceilings[metric] * (critical ? 1 : 0.8);
        if (spent > admission) return { state: 'limited', metric } as const;
      }
      const versions = Object.fromEntries(
        buckets.map((row) => [row.period, row.epoch]),
      );
      const result = await this.db.batch([
        param(
          `INSERT OR IGNORE INTO r09_reservation(id,day,lane,amounts)
          SELECT ?,?,?,? WHERE NOT EXISTS(
            SELECT 1 FROM json_each(?) p
            WHERE COALESCE((SELECT epoch FROM r09_budget_period s WHERE s.period=p.value),-1)
                <> COALESCE(json_extract(?, '$."' || p.value || '"'),-1))`,
          id,
          day,
          lane,
          encoded,
          JSON.stringify([day, month, 'storage']),
          JSON.stringify(versions),
        ),
        ...[day, month, 'storage'].map((key) => {
          const next = totals(
            (metric) =>
              (allocated.get(key)?.[metric] ?? 0) +
              (period(metric) === key ? cost[metric] : 0),
          );
          return param(
            `INSERT INTO r09_budget_period(period,epoch,total)
            SELECT ?,0,? WHERE changes()=1
            ON CONFLICT(period) DO UPDATE SET epoch=epoch+1,total=excluded.total`,
            key,
            JSON.stringify(next),
          );
        }),
      ]);
      if (result[0]?.meta.changes === 1) return { state: 'reserved' } as const;
    }
    return { state: 'contended' } as const;
  }
}
