import {
  type AccountObservation,
  assess,
  type BudgetCost,
  ZERO,
} from '../operations/policy';

const account = '1514f5aa90cda572796a699965567bee';
const stagingDb = '14a756a0-4721-482a-9021-47d237be6f02';
const stagingIdentity = `EXISTS(SELECT 1 FROM deployment_identity WHERE singleton=1
  AND environment='staging' AND database_name='astro-events-jp-staging' AND schema_version=2)`;

export const firstUseBase = {
  requests: 60,
  reads: 88_300,
  writes: 4_062,
  databaseBytes: 4_738_688,
  telemetry: 491_520,
  subrequests: 10,
} as const satisfies BudgetCost;

type AdditionalCosts = Readonly<
  Record<'migration' | 'supervision' | 'cleanup', BudgetCost>
>;

function reserveWithOverhead(costs: AdditionalCosts): BudgetCost {
  const total: BudgetCost = { ...firstUseBase };
  for (const phase of ['migration', 'supervision', 'cleanup'] as const) {
    for (const key of Object.keys(firstUseBase) as (keyof BudgetCost)[]) {
      const value = costs[phase]?.[key];
      if (!Number.isSafeInteger(value) || value < 0)
        throw Error('FIRST_OPERATION_OVERHEAD_UNKNOWN');
      total[key] =
        key === 'subrequests'
          ? Math.max(total[key], value)
          : total[key] + value;
      if (!Number.isSafeInteger(total[key]))
        throw Error('FIRST_OPERATION_OVERHEAD_UNKNOWN');
    }
  }
  return total;
}

/** Called only by a staging operator binding. The database owns the one-use counters. */
export class FirstOperation {
  private readonly reservation: BudgetCost;
  constructor(
    readonly db: D1Database,
    scope: { account: string; databaseId: string },
    private readonly evidence: () => AccountObservation | null,
    additionalCosts: AdditionalCosts,
    private readonly clock = Date.now,
  ) {
    if (scope.account !== account || scope.databaseId !== stagingDb)
      throw Error('FIRST_OPERATION_SCOPE_OR_RESERVATION');
    this.reservation = reserveWithOverhead(additionalCosts);
  }

  private checkedAt() {
    const now = this.clock();
    const observed = this.evidence();
    if (
      observed?.provenance !== 'cloudflare' ||
      !assess(observed, ZERO, this.reservation, now).allowed
    )
      throw Error('FIRST_OPERATION_BUDGET');
    return now;
  }

  async stop() {
    await this.db
      .prepare(
        `UPDATE r10_first_operation SET stopped=1 WHERE singleton=1 AND ${stagingIdentity}`,
      )
      .run();
  }

  async startNasa() {
    const now = this.checkedAt();
    return this.db
      .prepare(`UPDATE r10_first_operation SET nasa_started=?1
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NULL AND nasa_until>?1
        AND nasa_profile_b_until>?1 AND ${stagingIdentity}
        RETURNING singleton`)
      .bind(now)
      .first<number>('singleton');
  }

  async nasaActive() {
    return Boolean(
      await this.db
        .prepare(`SELECT 1 AS active FROM r10_first_operation
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NOT NULL
        AND nasa_until>?1 AND nasa_profile_b_until>?1
        AND ${stagingIdentity}`)
        .bind(this.checkedAt())
        .first('active'),
    );
  }

  async reserveNasaRequest(sequence: 1 | 2) {
    const now = this.checkedAt();
    const statement = await this.db
      .prepare(`UPDATE r10_first_operation SET nasa_requests=?1
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NOT NULL AND nasa_until>?2
        AND nasa_profile_b_until>?2
        AND nasa_requests=?1-1 AND (?1=1 OR nasa_robots_hash IS NOT NULL)
        AND ${stagingIdentity}`)
      .bind(sequence, now)
      .run();
    return statement.meta.changes === 1;
  }

  async pinNasaRobots(hash: string) {
    const now = this.checkedAt();
    const result = await this.db
      .prepare(`UPDATE r10_first_operation SET nasa_robots_hash=?2 WHERE singleton=1
        AND stopped=0 AND nasa_requests=1 AND nasa_until>?1 AND nasa_profile_b_until>?1
        AND (nasa_robots_hash IS NULL OR nasa_robots_hash=?2) AND ${stagingIdentity}`)
      .bind(now, hash)
      .run();
    return result.meta.changes === 1;
  }

  async telegramActive(delivery: string, hash: string, binding: string) {
    return Boolean(
      await this.db
        .prepare(`SELECT 1 AS active FROM r10_first_operation WHERE singleton=1 AND stopped=0
        AND telegram_delivery=? AND telegram_body_hash=? AND telegram_binding_hash=? AND telegram_until>?
        AND telegram_started IS NULL AND ${stagingIdentity}`)
        .bind(delivery, hash, binding, this.checkedAt())
        .first('active'),
    );
  }

  async reserveTelegram(
    delivery: string,
    hash: string,
    binding: string,
    owner: string,
  ) {
    const now = this.checkedAt();
    const result = await this.db
      .prepare(`UPDATE r10_first_operation SET telegram_started=?1
        WHERE singleton=1 AND stopped=0 AND telegram_started IS NULL
        AND telegram_until>?1 AND telegram_delivery=?2 AND telegram_body_hash=?3
        AND telegram_binding_hash=?4 AND ${stagingIdentity}
        AND EXISTS(SELECT 1 FROM r07_outbox WHERE id=?2 AND body_hash=?3 AND owner=?5
          AND part='copy' AND state='sending' AND started IS NOT NULL AND lease>?1)`)
      .bind(now, delivery, hash, binding, owner)
      .run();
    return result.meta.changes === 1;
  }
}
