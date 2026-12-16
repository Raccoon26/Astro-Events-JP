import planEvidence from '../../data/cloudflare-plan-evidence.json';
import { DAILY_BUDGET } from '../../src/budget';
import { trialCollectionMs, trialMinuteMs, trialStartDelayMs } from './timing';

const minute = trialMinuteMs;
const day = 1440 * minute;
export const maxCampaignSlots = 1200;
const maxDailySlots = 100;
export const personalPilotLimit = 10;
const storeLimit = 32_000_000;
const collectionStorageReserve = 1_200_000;

const limits = {
  requests: [9, DAILY_BUDGET.requests * 0.8],
  reads: [200, DAILY_BUDGET.reads * 0.8],
  writes: [50, DAILY_BUDGET.writes * 0.8],
  queueOps: [16, 8_000],
  telemetryBytes: [100_000, 400_000_000],
} as const;

type Metric = keyof typeof limits;
export const stagedSlotReservation = {
  requests: 15,
  reads: 275,
  writes: 84,
  queueOps: 16,
  telemetryBytes: 185_000,
} as const satisfies Record<Metric, number>;
export const structuralSlotReservation = {
  ...stagedSlotReservation,
  requests: 20,
  reads: 360,
  writes: 124,
  telemetryBytes: 255_000,
} as const;
export type VerifiedPermit = {
  generation: number;
  verifiedAt: number;
  payload: string;
};
type Variant = 'br6' | 'r10c';
type Slot = { at: number; variant: Variant };
type PilotScope =
  | { personalPilot?: false; priorPilotCollections?: 1 | 2 }
  | { personalPilot: true; priorPilotCollections: number };

export type CampaignManifest = PilotScope & {
  opensAt: number;
  expiresAt: number;
  closeoutAt?: number;
  builds: Record<Variant, string>;
  slots: readonly Slot[];
};

export type AccountReading = Readonly<
  Record<Metric, number> & {
    measuredAt: number;
    plan: 'free';
    cron: number;
    queueBacklog: number;
    accountDbBytes: number;
    projectDbBytes: number;
    trialDbBytes: number;
  }
>;

export const campaignSchema = [
  `CREATE TABLE r10c_campaign_control (
    id INTEGER PRIMARY KEY CHECK(id=1), opens_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL, stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN(0,1)),
    stopped_at INTEGER, closeout_at INTEGER, closeout_claimed_at INTEGER,
    shutdown_prepare_attempts INTEGER NOT NULL DEFAULT 0 CHECK(shutdown_prepare_attempts BETWEEN 0 AND 2),
    shutdown_prepared_at INTEGER,
    shutdown_attempts INTEGER NOT NULL DEFAULT 0 CHECK(shutdown_attempts BETWEEN 0 AND 2),
    shutdown_verified_at INTEGER
  )`,
  `CREATE TABLE r10c_campaign_slots (
    ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND 1200),
    at INTEGER NOT NULL UNIQUE,
    day_ordinal INTEGER NOT NULL CHECK(day_ordinal BETWEEN 1 AND 100),
    variant TEXT NOT NULL CHECK(variant IN('br6','r10c')),
    build TEXT NOT NULL, supervised_at INTEGER, claimed_at INTEGER, settled_at INTEGER
  )`,
] as const;

export const supervisorMeterSchema = `CREATE TABLE r10c_supervisor_meter(
  slot INTEGER PRIMARY KEY REFERENCES r10c_campaign_slots(at),
  generation INTEGER NOT NULL, account TEXT NOT NULL, started_at INTEGER NOT NULL,
  recorded_at INTEGER, payload TEXT, settlement_started_at INTEGER,
  profile_started_at INTEGER, profile_at INTEGER, profile_payload TEXT
)`;

export const usageReceiptSchema = `CREATE TABLE r10c_supervisor_usage(
  slot INTEGER NOT NULL REFERENCES r10c_campaign_slots(at),
  phase TEXT NOT NULL CHECK(phase IN('roster','cron-a','cron-b','roster-check','plan','traffic','queue','storage','d1')),
  generation INTEGER NOT NULL, account TEXT NOT NULL, started_at INTEGER NOT NULL,
  recorded_at INTEGER, payload TEXT, PRIMARY KEY(slot,phase)
)`;

function count(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function campaignSeed(db: D1Database, manifest: CampaignManifest) {
  const { opensAt, expiresAt, closeoutAt, builds, slots } = manifest;
  const prior = manifest.priorPilotCollections ?? 0;
  const validPilot = manifest.personalPilot
    ? count(prior) &&
      prior >= 2 &&
      slots.length >= 1 &&
      slots.length <= 3 &&
      prior + slots.length <= personalPilotLimit &&
      closeoutAt !== undefined
    : [0, 1, 2].includes(prior) &&
      slots.length >= 3 - prior &&
      (prior === 0 || (slots.length === 3 - prior && closeoutAt !== undefined));
  if (
    !count(opensAt) ||
    opensAt === 0 ||
    !count(expiresAt) ||
    opensAt % minute !== 0 ||
    expiresAt % minute !== 0 ||
    expiresAt <= opensAt ||
    Math.floor((expiresAt - 1) / day) - Math.floor(opensAt / day) >= 12 ||
    !validPilot ||
    slots.length > maxCampaignSlots ||
    !/^[0-9a-f]{64}$/.test(builds.br6) ||
    !/^[0-9a-f]{64}$/.test(builds.r10c) ||
    builds.br6 === builds.r10c
  )
    throw Error('INVALID_CAMPAIGN_MANIFEST');
  let last = opensAt - minute;
  const days = new Map<number, number>();
  const variantCounts = { br6: 0, r10c: 0 };
  const rows: Array<Slot & { dayOrdinal: number; build: string }> = [];
  for (const [i, { at, variant }] of slots.entries()) {
    const utcDay = Math.floor(at / day);
    const planned = (days.get(utcDay) ?? 0) + 1;
    if (
      !count(at) ||
      at % minute !== 0 ||
      at <= last ||
      (i > 0 && at - last < trialStartDelayMs + trialCollectionMs) ||
      at >= expiresAt ||
      (variant !== 'br6' && variant !== 'r10c') ||
      (i < 3 && variant !== 'r10c') ||
      planned > maxDailySlots ||
      ++variantCounts[variant] > 600
    )
      throw Error('INVALID_CAMPAIGN_SLOT');
    days.set(utcDay, planned);
    last = at;
    rows.push({ at, variant, dayOrdinal: planned, build: builds[variant] });
  }
  if (
    closeoutAt !== undefined &&
    (!count(closeoutAt) ||
      closeoutAt % minute !== 0 ||
      closeoutAt - last < trialStartDelayMs + trialCollectionMs ||
      closeoutAt >= expiresAt)
  )
    throw Error('INVALID_CAMPAIGN_CLOSEOUT');

  // Remain stopped until an operator separately verifies the provisioned
  // account, bindings, module bytes, schedule and evidence collector.
  return [
    db
      .prepare(`INSERT INTO r10c_campaign_control(id,opens_at,expires_at,stopped,closeout_at)
        VALUES(1,?,?,1,?)`)
      .bind(opensAt, expiresAt, closeoutAt ?? null),
    db
      .prepare(`INSERT INTO r10c_campaign_slots(ordinal,at,day_ordinal,variant,build)
      SELECT CAST(key AS INTEGER)+1,json_extract(value,'$.at'),
      json_extract(value,'$.dayOrdinal'),
      json_extract(value,'$.variant'),json_extract(value,'$.build')
      FROM json_each(?)`)
      .bind(JSON.stringify(rows)),
  ];
}

/** Call on a fresh, exclusively owned trial database; no production bindings. */
export async function initializeCampaign(
  db: D1Database,
  manifest: CampaignManifest,
) {
  await db.batch([
    ...campaignSchema.map((sql) => db.prepare(sql)),
    ...campaignSeed(db, manifest),
  ]);
}

const active =
  'EXISTS (SELECT 1 FROM r10c_campaign_control WHERE id=1 AND stopped=0 AND stopped_at IS NULL AND opens_at<=?1 AND expires_at>?1)';

/** Terminal for this manifest, including after a restart or a stale enable. */
export async function stopCampaign(
  db: D1Database,
  now: number,
  generation?: number,
) {
  if (!count(now)) throw Error('INVALID_CAMPAIGN_CLOCK');
  await db
    .prepare(`UPDATE r10c_campaign_control SET stopped=1, stopped_at=?1
      WHERE id=1 AND stopped_at IS NULL${generation === undefined ? '' : ' AND opens_at=?2'}`)
    .bind(now, ...(generation === undefined ? [] : [generation]))
    .run();
}

/** One claim per exact minute. Keep already reserved usage when delivery is uncertain. */
export async function reserveCampaignSlot(
  db: D1Database,
  scheduledAt: number,
  now: number,
  account: AccountReading,
  mode?: 'staged' | VerifiedPermit,
) {
  if (
    !count(now) ||
    !count(scheduledAt) ||
    scheduledAt % minute !== 0 ||
    now < scheduledAt ||
    now - scheduledAt > trialStartDelayMs ||
    Math.floor(now / day) !== Math.floor(scheduledAt / day) ||
    account.plan !== 'free' ||
    !count(account.measuredAt) ||
    account.measuredAt > now ||
    now - account.measuredAt > 15 * minute ||
    Math.floor(now / day) !== Math.floor(account.measuredAt / day) ||
    !count(account.cron) ||
    account.cron >= 4 ||
    account.queueBacklog !== 0 ||
    !count(account.accountDbBytes) ||
    account.accountDbBytes + storeLimit >= 3_200_000_000 ||
    !count(account.projectDbBytes) ||
    account.projectDbBytes + storeLimit >= DAILY_BUDGET.databaseBytes * 0.8 ||
    !count(account.trialDbBytes) ||
    account.trialDbBytes +
      (typeof mode === 'object' ? collectionStorageReserve : 0) >=
      storeLimit
  )
    return null;

  let reservationsAvailable = maxDailySlots;
  for (const key of Object.keys(limits) as Metric[]) {
    const [baselineReservation, accountStop] = limits[key];
    const reservation =
      typeof mode === 'object'
        ? structuralSlotReservation[key]
        : mode === 'staged'
          ? stagedSlotReservation[key]
          : baselineReservation;
    if (!count(account[key])) return null;
    reservationsAvailable = Math.min(
      reservationsAvailable,
      Math.floor((accountStop - 1 - account[key]) / reservation),
    );
  }
  if (reservationsAvailable < 1) return null;

  // Structural reservations may skip unclaimed slots and closed failures.
  // Day ordinals conservatively still charge each earlier planned reservation.
  const statement = db
    .prepare(`UPDATE r10c_campaign_slots AS s SET claimed_at=?1
    WHERE at=?2 AND claimed_at IS NULL AND ${active}
      AND ${
        typeof mode === 'object'
          ? `NOT EXISTS(SELECT 1 FROM (
        SELECT p.at,p.claimed_at,p.settled_at FROM r10c_campaign_slots p WHERE p.ordinal<s.ordinal
        AND p.claimed_at IS NOT NULL ORDER BY p.ordinal DESC LIMIT 1
      ) p WHERE p.settled_at IS NULL AND NOT EXISTS(SELECT 1 FROM r10c_supervisor_meter m
        WHERE m.slot=p.at AND m.generation=?4 AND m.account=?7 AND m.profile_payload IN ('deferred:cpu','deferred:metrics','deferred:network')
        AND p.claimed_at+${trialCollectionMs}<=?1))`
          : `(s.ordinal=1 OR EXISTS (
        SELECT 1 FROM r10c_campaign_slots p WHERE p.ordinal=s.ordinal-1 AND p.settled_at IS NOT NULL
      ))`
      }
      AND s.day_ordinal<=?3${
        typeof mode === 'object'
          ? `
      AND EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1 AND opens_at=?4)
      AND EXISTS(SELECT 1 FROM r10c_supervisor_meter WHERE slot=s.at AND generation=?4
        AND recorded_at=?5 AND payload=?6 AND account=?7 AND profile_payload IS NULL)`
          : ''
      }
    RETURNING ordinal,variant,build`)
    .bind(
      now,
      scheduledAt,
      reservationsAvailable,
      ...(typeof mode === 'object'
        ? [
            mode.generation,
            mode.verifiedAt,
            mode.payload,
            planEvidence.accountId,
          ]
        : []),
    );
  type Claim = { ordinal: number; variant: Variant; build: string };
  if (typeof mode !== 'object') return statement.first<Claim>();
  // Both statements share a D1 transaction. Only this batch's successful
  // reservation can arm the shadow collection row and its stage trigger.
  const [reservation, arm] = await db.batch([
    statement,
    db
      .prepare(`INSERT INTO r10br2_slots(ordinal,scheduled_at,started_at)
      SELECT ordinal,at,claimed_at FROM r10c_campaign_slots
      WHERE at=?1 AND claimed_at=?2 AND changes()=1
      RETURNING ordinal`)
      .bind(scheduledAt, now),
  ]);
  const claim = reservation?.results[0] as Claim | undefined;
  if (claim && arm?.results.length !== 1)
    throw Error('STRUCTURAL_STAGE_NOT_ARMED');
  return claim ?? null;
}

const phases = [
  'cron',
  'robots',
  'rss',
  'sign',
  'quarantine',
  'fixture-robots',
  'fixture-rss',
] as const;
export type InvocationEvidence = {
  phase: (typeof phases)[number];
  cpuUs: number;
  startupUs: number | null;
  requests: number;
  status: 'ok' | 'error';
};
export type SettlementFence = {
  generation: number;
  claimedAt: number;
  final: boolean;
  deadline: number;
  recoverable?: boolean;
};

/** Trusted analytics adapter input. Missing telemetry never approves the next slot. */
export async function settleCampaignSlot(
  db: D1Database,
  now: number,
  proof: {
    scheduledAt: number;
    build: string;
    invocations: readonly InvocationEvidence[];
    verifiedQuarantine: boolean;
    fence?: SettlementFence;
  },
) {
  if (!count(now) || !count(proof.scheduledAt) || now < proof.scheduledAt)
    return false;
  const phaseSet = new Set(proof.invocations.map(({ phase }) => phase));
  if (
    proof.invocations.length !== phases.length ||
    !phases.every((phase) => phaseSet.has(phase)) ||
    proof.invocations.some(
      ({ cpuUs, startupUs, requests, status }) =>
        (status !== 'ok' && status !== 'error') ||
        requests !== 1 ||
        !count(cpuUs) ||
        (startupUs !== null && !count(startupUs)),
    )
  )
    return false;
  const claimed = `at=?2 AND build=?3 AND claimed_at IS NOT NULL AND claimed_at<=?1 AND settled_at IS NULL${proof.fence ? ' AND claimed_at=?4 AND EXISTS(SELECT 1 FROM r10c_campaign_control WHERE id=1 AND opens_at=?5)' : ''}`;
  const args = [
    now,
    proof.scheduledAt,
    proof.build,
    ...(proof.fence ? [proof.fence.claimedAt, proof.fence.generation] : []),
  ];
  if (
    !proof.verifiedQuarantine ||
    proof.invocations.some(
      ({ cpuUs, status }) => status !== 'ok' || cpuUs > 10_000,
    )
  ) {
    await db
      .prepare(`UPDATE r10c_campaign_control SET stopped=1,stopped_at=?1
      WHERE id=1 AND stopped_at IS NULL
        AND EXISTS (SELECT 1 FROM r10c_campaign_slots WHERE ${claimed})`)
      .bind(...args)
      .run();
    return false;
  }
  const update = db
    .prepare(`UPDATE r10c_campaign_slots SET settled_at=?1
    WHERE ${claimed} AND ${active}`)
    .bind(...args);
  if (proof.fence?.final) {
    const [result] = await db.batch([
      update,
      db
        .prepare(`UPDATE r10c_campaign_control SET stopped=1,stopped_at=?1
      WHERE id=1 AND opens_at=?2 AND stopped=0 AND stopped_at IS NULL AND EXISTS (
        SELECT 1 FROM r10c_campaign_slots WHERE at=?3 AND claimed_at=?4 AND settled_at=?1
        AND ordinal=(SELECT MAX(ordinal) FROM r10c_campaign_slots))`)
        .bind(
          now,
          proof.fence.generation,
          proof.scheduledAt,
          proof.fence.claimedAt,
        ),
    ]);
    return result?.meta.changes === 1;
  }
  const result = await update.run();
  return result.meta.changes === 1;
}
