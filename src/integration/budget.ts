import { limits, type UsageObservation } from '../admin/policy';
import { caps, catalogReadCost } from '../astronomy/catalog/budget';
import { DAILY_BUDGET } from '../budget';

export const budgetSchema = [
  `CREATE TABLE r09_budget_period (
    period TEXT PRIMARY KEY, epoch INTEGER NOT NULL, total TEXT NOT NULL CHECK(json_valid(total)),
    catalog_reads INTEGER NOT NULL DEFAULT 0 CHECK(catalog_reads BETWEEN 0 AND 160)
  )`,
  `CREATE TABLE r09_reservation (
    id TEXT PRIMARY KEY, day TEXT NOT NULL, lane TEXT NOT NULL, amounts TEXT NOT NULL CHECK(json_valid(amounts)),
    planned_catalog_read INTEGER NOT NULL DEFAULT 0 CHECK(planned_catalog_read IN (0,1))
  )`,
  `CREATE TABLE r09_receipt (
    id TEXT PRIMARY KEY REFERENCES r09_reservation(id), outcome TEXT NOT NULL
      CHECK(outcome IN ('completed','failed','uncertain','overrun')),
    actual TEXT CHECK(actual IS NULL OR json_valid(actual)), finished INTEGER NOT NULL
  )`,
  "CREATE INDEX r09_overrun ON r09_receipt(id) WHERE outcome='overrun'",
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
type Lane =
  | 'events'
  | 'science'
  | 'member'
  | 'delivery'
  | 'admin'
  | 'ads'
  | 'backup'
  | 'protection-check'
  | 'protection';
type Bucket = {
  period: string;
  epoch: number;
  total: string;
  catalog_reads: number;
};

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
  async reserve(
    id: string,
    lane: Lane,
    input: Partial<Resources>,
    includedCatalogRead = false,
  ) {
    if (
      !/^[a-zA-Z0-9._-]{1,80}$/.test(id) ||
      ![
        'events',
        'science',
        'member',
        'delivery',
        'admin',
        'ads',
        'backup',
        'protection-check',
        'protection',
      ].includes(lane) ||
      Object.keys(input).some((metric) => !Object.hasOwn(ceilings, metric))
    )
      throw Error('Invalid integration reservation');
    const cost = totals((metric) => input[metric] ?? 0);
    if (!metrics.every((metric) => checked(cost[metric])))
      throw Error('Invalid integration cost');
    if (
      lane === 'protection-check' &&
      metrics.some(
        (metric) =>
          cost[metric] >
          (metric === 'workerRequests' ? 1 : metric === 'd1Reads' ? 8 : 0),
      )
    )
      throw Error('Invalid protection preflight cost');
    if (
      includedCatalogRead &&
      (lane !== 'science' ||
        cost.d1Reads !== catalogReadCost.reads ||
        cost.d1Writes !== catalogReadCost.writes)
    )
      throw Error('Invalid catalog allocation');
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
        'SELECT day,lane,amounts,planned_catalog_read FROM r09_reservation WHERE id=?',
        id,
      ).first<{
        day: string;
        lane: Lane;
        amounts: string;
        planned_catalog_read: number;
      }>();
      if (prior)
        return {
          state:
            prior.day === day &&
            prior.lane === lane &&
            prior.amounts === encoded &&
            prior.planned_catalog_read === Number(includedCatalogRead)
              ? 'duplicate'
              : 'conflict',
        } as const;
      const observation = this.observe();
      if (
        observation?.source !== 'synthetic' ||
        !Number.isSafeInteger(observation.checkedAt) ||
        observation.checkedAt > at ||
        at - observation.checkedAt >= 900000 ||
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
      const protective = lane === 'protection' || lane === 'protection-check';
      const critical = protective || lane === 'events';
      const share =
        lane === 'protection'
          ? 1
          : lane === 'protection-check'
            ? 0.95
            : lane === 'events'
              ? 0.9
              : 0.8;
      const halted = await param(
        "SELECT id FROM r09_receipt WHERE outcome='overrun' LIMIT 1",
      ).first();
      if (halted && !protective)
        return { state: 'limited', metric: 'account-overrun' } as const;
      if (
        observation.account.workerCpuMs + observation.reserved.workerCpuMs >=
        (critical ? 10 : 8)
      )
        return { state: 'limited', metric: 'workerCpuMs' } as const;
      const buckets = (
        await param(
          'SELECT period,epoch,total,catalog_reads FROM r09_budget_period WHERE period IN (?,?,?)',
          day,
          month,
          'storage',
        ).all<Bucket>()
      ).results;
      const allocated = new Map(
        buckets.map((row) => [row.period, JSON.parse(row.total) as Resources]),
      );
      const covered = Math.min(
        caps.reads,
        (buckets.find((row) => row.period === day)?.catalog_reads ?? 0) +
          Number(includedCatalogRead),
      );
      for (const metric of metrics) {
        // Reserve the existing event allocation plus an independent protection band.
        // The observation must include committed use from other account projects.
        const floor =
          metric === 'd1Reads'
            ? 784800 - covered * catalogReadCost.reads
            : metric === 'd1Writes'
              ? 33280 - covered * catalogReadCost.writes
              : 0;
        const reserved = Math.max(observation.reserved[metric], floor);
        const spent =
          observation.account[metric] +
          reserved +
          (allocated.get(period(metric))?.[metric] ?? 0) +
          cost[metric];
        const admission = ceilings[metric] * share;
        if (spent > admission) return { state: 'limited', metric } as const;
      }
      const versions = Object.fromEntries(
        buckets.map((row) => [row.period, row.epoch]),
      );
      const result = await this.db.batch([
        param(
          `INSERT OR IGNORE INTO r09_reservation(id,day,lane,amounts,planned_catalog_read)
          SELECT ?,?,?,?,? WHERE NOT EXISTS(
            SELECT 1 FROM json_each(?) p
            WHERE COALESCE((SELECT epoch FROM r09_budget_period s WHERE s.period=p.value),-1)
                <> COALESCE(json_extract(?, '$."' || p.value || '"'),-1))
          AND (? IN ('protection','protection-check') OR NOT EXISTS(SELECT 1 FROM r09_receipt WHERE outcome='overrun'))`,
          id,
          day,
          lane,
          encoded,
          Number(includedCatalogRead),
          JSON.stringify([day, month, 'storage']),
          JSON.stringify(versions),
          lane,
        ),
        ...[day, month, 'storage']
          .filter(
            (key) =>
              (key === day && includedCatalogRead) ||
              metrics.some(
                (metric) => period(metric) === key && cost[metric] > 0,
              ),
          )
          .map((key) => {
            const next = totals(
              (metric) =>
                (allocated.get(key)?.[metric] ?? 0) +
                (period(metric) === key ? cost[metric] : 0),
            );
            return param(
              `INSERT INTO r09_budget_period(period,epoch,total,catalog_reads)
            SELECT ?,0,?,? WHERE changes()=1
            ON CONFLICT(period) DO UPDATE SET epoch=epoch+1,total=excluded.total,catalog_reads=excluded.catalog_reads`,
              key,
              JSON.stringify(next),
              key === day ? covered : 0,
            );
          }),
      ]);
      if (result[0]?.meta.changes === 1) return { state: 'reserved' } as const;
    }
    return { state: 'contended' } as const;
  }

  /** A receipt records evidence. Unsettled and settled reservations both stay charged. */
  async settle(
    id: string,
    outcome: 'completed' | 'failed' | 'uncertain',
    actual?: Partial<Resources>,
  ) {
    if (
      actual &&
      Object.entries(actual).some(
        ([key, value]) => !Object.hasOwn(ceilings, key) || !checked(value),
      )
    )
      throw Error('Invalid integration usage receipt');
    const reservation = await this.db
      .prepare('SELECT amounts FROM r09_reservation WHERE id=?')
      .bind(id)
      .first<string>('amounts');
    if (reservation === null) return 'missing';
    const held = JSON.parse(reservation) as Resources;
    const state =
      actual && metrics.some((m) => (actual[m] ?? 0) > held[m])
        ? 'overrun'
        : outcome;
    const recorded = actual
      ? JSON.stringify(
          Object.fromEntries(
            metrics
              .filter((m) => actual[m] !== undefined)
              .map((m) => [m, actual[m]]),
          ),
        )
      : null;
    const insert = await this.db
      .prepare(
        'INSERT OR IGNORE INTO r09_receipt(id,outcome,actual,finished) VALUES (?,?,?,?)',
      )
      .bind(id, state, recorded, this.clock())
      .run();
    if (insert.meta.changes) return state;
    const old = await this.db
      .prepare('SELECT outcome,actual FROM r09_receipt WHERE id=?')
      .bind(id)
      .first<{ outcome: string; actual: string | null }>();
    return old?.outcome === state && old.actual === recorded
      ? 'duplicate'
      : 'conflict';
  }
}
