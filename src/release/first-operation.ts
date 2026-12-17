import {
  type AccountObservation,
  assess,
  type BudgetCost,
  ZERO,
} from '../operations/policy';

export const firstAccount = '1514f5aa90cda572796a699965567bee';
export const firstStagingDb = '14a756a0-4721-482a-9021-47d237be6f02';
export const stagingIdentity = `EXISTS(SELECT 1 FROM deployment_identity WHERE singleton=1
  AND environment='staging' AND database_name='astro-events-jp-staging' AND schema_version=2)`;
export const firstNasaScope = {
  lane: 'astronomy',
  sourceId: 'nasa',
  kind: 'news',
  url: 'https://www.nasa.gov/news-release/feed/',
} as const;
const nasaGrant = `EXISTS(SELECT 1 FROM r02_grants WHERE source_id='nasa' AND lane='astronomy'
  AND kind='news' AND origin='https://www.nasa.gov' AND paths='["/news-release/feed/"]'
  AND fingerprint=? AND revoked=0 AND deadline>?)`;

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
    private readonly sourceApproval?: string,
  ) {
    if (
      scope.account !== firstAccount ||
      scope.databaseId !== firstStagingDb ||
      (sourceApproval !== undefined && !/^[a-f0-9]{64}$/.test(sourceApproval))
    )
      throw Error('FIRST_OPERATION_SCOPE_OR_RESERVATION');
    this.reservation = reserveWithOverhead(additionalCosts);
  }

  private grant(at: number) {
    return this.sourceApproval === undefined
      ? { sql: '1', args: [] }
      : { sql: nasaGrant, args: [this.sourceApproval, at] };
  }

  /** The one-use NASA reservation and its current grant fence later science work. */
  scienceFence(at: number) {
    const grant = this.grant(at);
    return {
      sql: `${stagingIdentity} AND ${grant.sql} AND EXISTS(SELECT 1 FROM r10_first_operation
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NOT NULL AND nasa_requests=2
        AND nasa_until>? AND nasa_profile_b_until>?)`,
      args: [...grant.args, at, at],
    };
  }

  async readyForScience(db: D1Database) {
    if (db !== this.db || this.sourceApproval === undefined) return false;
    const fence = this.scienceFence(this.checkedAt());
    return Boolean(
      await db
        .prepare(`SELECT 1 WHERE ${fence.sql}`)
        .bind(...fence.args)
        .first(),
    );
  }

  async receiptId() {
    const fence = this.scienceFence(this.checkedAt());
    return this.db
      .prepare(`SELECT 'first-nasa-' || nasa_started AS id FROM r10_first_operation
      WHERE singleton=1 AND ${fence.sql}`)
      .bind(...fence.args)
      .first<string>('id');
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
    const grant = this.grant(now);
    return this.db
      .prepare(`UPDATE r10_first_operation SET nasa_started=?1
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NULL AND nasa_until>?1
        AND nasa_profile_b_until>?1 AND ${stagingIdentity} AND ${grant.sql}
        RETURNING singleton`)
      .bind(now, ...grant.args)
      .first<number>('singleton');
  }

  async nasaActive() {
    const now = this.checkedAt();
    const grant = this.grant(now);
    return Boolean(
      await this.db
        .prepare(`SELECT 1 AS active FROM r10_first_operation
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NOT NULL
        AND nasa_until>?1 AND nasa_profile_b_until>?1
        AND ${stagingIdentity} AND ${grant.sql}`)
        .bind(now, ...grant.args)
        .first('active'),
    );
  }

  async reserveNasaRequest(sequence: 1 | 2) {
    const now = this.checkedAt();
    const grant = this.grant(now);
    const statement = await this.db
      .prepare(`UPDATE r10_first_operation SET nasa_requests=?1
        WHERE singleton=1 AND stopped=0 AND nasa_started IS NOT NULL AND nasa_until>?2
        AND nasa_profile_b_until>?2
        AND nasa_requests=?1-1 AND (?1=1 OR nasa_robots_hash IS NOT NULL)
        AND ${stagingIdentity} AND ${grant.sql}`)
      .bind(sequence, now, ...grant.args)
      .run();
    return statement.meta.changes === 1;
  }

  async pinNasaRobots(hash: string) {
    const now = this.checkedAt();
    const grant = this.grant(now);
    const result = await this.db
      .prepare(`UPDATE r10_first_operation SET nasa_robots_hash=?2 WHERE singleton=1
        AND stopped=0 AND nasa_requests=1 AND nasa_until>?1 AND nasa_profile_b_until>?1
        AND (nasa_robots_hash IS NULL OR nasa_robots_hash=?2) AND ${stagingIdentity} AND ${grant.sql}`)
      .bind(now, hash, ...grant.args)
      .run();
    return result.meta.changes === 1;
  }

  async telegramActive(delivery: string, hash: string, binding: string) {
    const now = this.checkedAt();
    const fence =
      this.sourceApproval === undefined
        ? { sql: stagingIdentity, args: [] }
        : this.scienceFence(now);
    return Boolean(
      await this.db
        .prepare(`SELECT 1 AS active FROM r10_first_operation WHERE singleton=1 AND stopped=0
        AND telegram_delivery=? AND telegram_body_hash=? AND telegram_binding_hash=? AND telegram_until>?
        AND telegram_started IS NULL AND ${fence.sql}`)
        .bind(delivery, hash, binding, now, ...fence.args)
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
    const fence =
      this.sourceApproval === undefined
        ? { sql: stagingIdentity, args: [] }
        : this.scienceFence(now);
    const result = await this.db
      .prepare(`UPDATE r10_first_operation SET telegram_started=?1
        WHERE singleton=1 AND stopped=0 AND telegram_started IS NULL
        AND telegram_until>?1 AND telegram_delivery=?2 AND telegram_body_hash=?3
        AND telegram_binding_hash=?4
        AND EXISTS(SELECT 1 FROM r07_outbox WHERE id=?2 AND body_hash=?3 AND owner=?5
          AND part='copy' AND state='sending' AND started IS NOT NULL AND lease>?1)
        AND ${fence.sql}`)
      .bind(now, delivery, hash, binding, owner, ...fence.args)
      .run();
    return result.meta.changes === 1;
  }
}
