import {
  type CampaignManifest,
  campaignSeed,
  usageReceiptSchema,
} from './campaign';
import { scheduleSeed } from './staged-schedule';
import { trialCollectionMs } from './timing';

// Child tables precede their parents so the reset preserves all foreign keys.
// The evidence stores named columns, including the full signed and raw payloads.
const activeTables = {
  r10c_supervisor_usage:
    'slot phase generation account started_at recorded_at payload',
  r10c_supervisor_meter:
    'slot generation account started_at recorded_at payload settlement_started_at profile_started_at profile_at profile_payload',
  r10c_supervisor_ticks: 'at cron phase slot',
  r10c_fixture_receipts: 'slot phase',
  r10br5_stage:
    'slot generation armed_at deadline phase rrset v4 v6 robots_at fetched_at raw_type raw_text wire',
  r10br4_arm: 'slot armed_at mode',
  r10br4_result: 'slot result completed_at v4 v6 capture_id',
  r10br4_quarantine: 'capture_id signed_body parsed_items',
  r10br2_slots: 'ordinal scheduled_at started_at finished requests',
  r10br2_control: 'id stopped',
  r10c_campaign_slots:
    'ordinal at day_ordinal variant build supervised_at claimed_at settled_at',
  r10c_campaign_control:
    'id opens_at expires_at stopped stopped_at closeout_at closeout_claimed_at shutdown_prepare_attempts shutdown_prepared_at shutdown_attempts shutdown_verified_at',
};

const retired = 'r10c_retired_pilot';
const evidence = 'r10c_pilot_evidence';
const prepared = 'r10c_pilot_prepared';
const stabilityPrepared = 'r10c_stability_prepared';
export const stabilitySlots = 30;
const control = 'r10c_campaign_control';
const slots = 'r10c_campaign_slots';
const ticks = 'r10c_supervisor_ticks';

type RotationScope = {
  previous: { opensAt: number; stoppedAt: number; verifiedAt: number };
  crons: Readonly<Record<string, string>>;
  structural?: true;
};

export type PilotRotation = RotationScope & {
  next: CampaignManifest & { personalPilot: true; closeoutAt: number };
  /** Supply the known historic archive names once, and verify them against D1. */
  legacyGenerations?: readonly number[];
};

export type StabilityRotation = RotationScope & {
  next: CampaignManifest & { personalPilot?: false; closeoutAt: number };
  completedPilotAttempts: number;
};

async function bootstrapPilotHistory(db: D1Database, previous: number) {
  const meter = await db
    .prepare('PRAGMA table_info(r10c_supervisor_meter)')
    .all<{ name: string }>();
  const expected = activeTables.r10c_supervisor_meter.split(' ');
  const actual = meter.results.map(({ name }) => name);
  if (
    ![expected.length - 3, expected.length].includes(actual.length) ||
    actual.some((name, index) => name !== expected[index])
  )
    throw Error('UNEXPECTED_ACTIVE_METER_SCHEMA');
  const statements = [
    ...expected
      .slice(actual.length)
      .map((name) =>
        db.prepare(
          `ALTER TABLE r10c_supervisor_meter ADD COLUMN ${name} ${name === 'profile_payload' ? 'TEXT' : 'INTEGER'}`,
        ),
      ),
    db.prepare(
      usageReceiptSchema.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'),
    ),
    db.prepare(`CREATE TABLE ${retired} (
      generation INTEGER NOT NULL PRIMARY KEY, successor INTEGER NOT NULL CHECK(successor>generation),
      cumulative INTEGER NOT NULL CHECK(cumulative BETWEEN 2 AND 10),
      claimed INTEGER NOT NULL CHECK(claimed BETWEEN 0 AND 3),
      settled INTEGER NOT NULL CHECK(settled BETWEEN 0 AND claimed)
    ) WITHOUT ROWID`),
    db.prepare(`CREATE TABLE ${evidence} (
      generation INTEGER NOT NULL REFERENCES ${retired}(generation),
      source TEXT NOT NULL, original_rowid INTEGER NOT NULL,
      value TEXT NOT NULL CHECK(json_valid(value)),
      PRIMARY KEY(generation,source,original_rowid)
    ) WITHOUT ROWID`),
    db.prepare(`CREATE TABLE ${prepared} (
      generation INTEGER NOT NULL PRIMARY KEY REFERENCES ${retired}(generation),
      opens_at INTEGER NOT NULL, slot_count INTEGER NOT NULL CHECK(slot_count BETWEEN 1 AND 3)
    ) WITHOUT ROWID`),
    ...[retired, evidence, prepared].flatMap((table) =>
      ['UPDATE', 'DELETE'].map((operation) =>
        db.prepare(`CREATE TRIGGER ${table}_lock_${operation}
        BEFORE ${operation} ON ${table} BEGIN SELECT RAISE(ABORT,'retained pilot evidence'); END`),
      ),
    ),
    // Keep the unconditional update lock from the original schedule.
    ...['DELETE', 'INSERT'].map((operation) =>
      db.prepare(`DROP TRIGGER r10c_schedule_${previous}_${operation}`),
    ),
    db.prepare(`CREATE TRIGGER ${ticks}_lock_delete BEFORE DELETE ON ${ticks}
      WHEN NOT EXISTS(SELECT 1 FROM ${control} c JOIN ${evidence} e ON e.generation=c.opens_at
        AND e.source='${ticks}' AND e.original_rowid=OLD.rowid
        WHERE c.id=1 AND c.stopped=1 AND c.shutdown_verified_at IS NOT NULL)
      BEGIN SELECT RAISE(ABORT,'sealed schedule'); END`),
    db.prepare(`CREATE TRIGGER ${ticks}_lock_insert BEFORE INSERT ON ${ticks}
      WHEN NOT EXISTS(SELECT 1 FROM ${control} c WHERE c.id=1 AND c.stopped=1
        AND c.stopped_at IS NULL AND NOT EXISTS(SELECT 1 FROM ${prepared} p WHERE p.opens_at=c.opens_at))
      BEGIN SELECT RAISE(ABORT,'sealed schedule'); END`),
    db.prepare(
      `CREATE UNIQUE INDEX ${prepared}_opens ON ${prepared}(opens_at)`,
    ),
    db.prepare(`CREATE TRIGGER ${control}_reject_retired BEFORE INSERT ON ${control}
      WHEN EXISTS(SELECT 1 FROM ${retired} WHERE generation=NEW.opens_at)
      BEGIN SELECT RAISE(ABORT,'retired pilot generation'); END`),
    db.prepare(`CREATE TRIGGER ${control}_preserve_stop BEFORE UPDATE ON ${control}
      WHEN NEW.opens_at<>OLD.opens_at OR (OLD.stopped_at IS NOT NULL
        AND (NEW.stopped<>1 OR NEW.stopped_at IS NOT OLD.stopped_at))
      BEGIN SELECT RAISE(ABORT,'terminal pilot control'); END`),
  ];
  return { statements, meta: meter.meta };
}

/** Rotate only a physically closed, small staged Pilot. All mutations use one D1 batch. */
export async function rotateProtectedPilot(
  db: D1Database,
  plan: PilotRotation,
) {
  if (!plan.next.personalPilot) throw Error('INVALID_PILOT_MODE');
  return rotateClosedPilot(
    db,
    plan,
    plan.next.priorPilotCollections,
    plan.legacyGenerations,
  );
}

/** Install the first stability window only after three signed, settled Pilot slots. */
export async function prepareProtectedStability(
  db: D1Database,
  plan: StabilityRotation,
) {
  if (
    plan.next.personalPilot ||
    plan.next.priorPilotCollections !== undefined ||
    plan.next.slots.length !== stabilitySlots ||
    plan.next.slots.some(({ variant }) => variant !== 'r10c') ||
    !Number.isSafeInteger(plan.completedPilotAttempts)
  )
    throw Error('INVALID_STABILITY_MODE');
  return rotateClosedPilot(db, plan, plan.completedPilotAttempts);
}

async function rotateClosedPilot(
  db: D1Database,
  plan: PilotRotation | StabilityRotation,
  pilotAttempts: number,
  legacy?: readonly number[],
) {
  const { previous, next, crons } = plan;
  const stability = 'completedPilotAttempts' in plan;
  const { opensAt, stoppedAt, verifiedAt } = previous;
  if (
    ![opensAt, stoppedAt, verifiedAt].every(Number.isSafeInteger) ||
    opensAt <= 0 ||
    stoppedAt <= 0 ||
    verifiedAt < stoppedAt ||
    next.opensAt <= verifiedAt ||
    (legacy &&
      (legacy.length < 1 ||
        legacy.length > 10 ||
        new Set(legacy).size !== legacy.length ||
        legacy.some(
          (time) => !Number.isSafeInteger(time) || time <= 0 || time >= opensAt,
        )))
  )
    throw Error('INVALID_PILOT_ROTATION');

  const seed = campaignSeed(db, next);
  const schedule = scheduleSeed(
    db,
    next.slots.map(({ at }) => at),
    next.opensAt,
    next.closeoutAt,
    next.expiresAt,
    crons,
    plan.structural ? 'structural' : 'usage',
  );

  // Legacy archive inventory is checked once. Later rotations use the indexed
  // predecessor and never reopen historic tables or inspect sqlite_schema.
  const formerCount = legacy
    ? `CASE WHEN (SELECT count(*) FROM sqlite_schema WHERE type='table'
         AND name GLOB 'archive_*_r10c_campaign_control')=${legacy.length}
       THEN ${legacy
         .map(
           (time) => `(
         SELECT CASE WHEN (SELECT count(*) FROM archive_${time}_${slots} WHERE claimed_at IS NOT NULL)<=3
           THEN (SELECT count(*) FROM archive_${time}_${slots} WHERE claimed_at IS NOT NULL) END
         FROM archive_${time}_${control} WHERE id=1 AND opens_at=${time}
         AND stopped=1 AND stopped_at IS NOT NULL AND shutdown_verified_at IS NOT NULL AND expires_at<=?1
       )`,
         )
         .join(' + ')} END`
    : `(SELECT r.cumulative FROM ${retired} r JOIN ${prepared} p ON p.generation=r.generation
         WHERE r.generation=(SELECT MAX(generation) FROM ${retired}) AND r.successor=?2 AND p.opens_at=?2)`;

  const tables = Object.entries(activeTables);
  // Three slots, at most 40 ticks, 27 usage receipts or 6 fixture receipts.
  // Use a bounded count before copying a generation.
  const tableBounds = tables
    .map(([name]) => {
      const cap =
        name === ticks
          ? 40
          : name === 'r10c_supervisor_usage'
            ? 27
            : name === 'r10c_fixture_receipts'
              ? 6
              : name.endsWith('_control')
                ? 1
                : 3;
      return `(SELECT count(*) FROM (SELECT 1 FROM ${name} LIMIT ${cap + 1}))<=${cap}`;
    })
    .join(' AND ');
  const record = db
    .prepare(`INSERT INTO ${retired}(generation,successor,cumulative,claimed,settled)
    SELECT CASE WHEN c.opens_at=?2 AND c.stopped=1 AND c.stopped_at=?3
      AND c.shutdown_verified_at=?4
      AND ((c.stopped_at>=c.opens_at AND c.expires_at<=?1) OR (c.stopped_at<c.opens_at AND claimed=0))
      AND EXISTS(SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=1)
      AND ${tableBounds} AND former + claimed=CAST(?5 AS INTEGER)
      ${
        stability
          ? `AND claimed=3 AND settled=3 AND c.expires_at<=?1
        AND (SELECT count(*) FROM ${slots} s JOIN r10br4_result r ON r.slot=s.at
          JOIN r10br4_quarantine q ON q.capture_id=r.capture_id
          WHERE s.variant='r10c' AND s.build=?6 AND s.claimed_at IS NOT NULL AND s.settled_at IS NOT NULL
          AND r.result='signed-quarantine' AND r.completed_at BETWEEN s.claimed_at AND s.claimed_at+${trialCollectionMs})=3`
          : ''
      }
      THEN c.opens_at END,
      ?1, former + claimed, claimed, settled
    FROM (SELECT (${formerCount}) AS former,
      (SELECT count(*) FROM (SELECT 1 FROM ${slots} WHERE claimed_at IS NOT NULL LIMIT 4)) AS claimed,
      (SELECT count(*) FROM (SELECT 1 FROM ${slots} WHERE settled_at IS NOT NULL LIMIT 4)) AS settled)
    LEFT JOIN ${control} c ON c.id=1`)
    .bind(
      next.opensAt,
      opensAt,
      stoppedAt,
      verifiedAt,
      pilotAttempts,
      ...(stability ? [next.builds.r10c] : []),
    );

  const bootstrap = legacy ? await bootstrapPilotHistory(db, opensAt) : null;
  // A post-upgrade schedule is sealed atomically with its receipt layout.
  // Inspect only the first eight ticks of an already rotated generation.
  const layoutPhase = plan.structural ? 'roster' : 'storage';
  const usageLayout = await db
    .prepare(
      legacy
        ? `SELECT instr(sql,char(39)||'${layoutPhase}'||char(39))=0 AS upgrade FROM sqlite_schema
       WHERE type='table' AND name='r10c_supervisor_usage'`
        : `SELECT NOT EXISTS(SELECT 1 FROM (SELECT phase FROM ${ticks} ORDER BY at LIMIT 8)
       WHERE phase='${layoutPhase}') AS upgrade`,
    )
    .all<{ upgrade: number }>();
  const needsStoragePhase = usageLayout.results[0]?.upgrade === 1;
  // The previous schema rejects the new phase. Preserve the old rows in the
  // same batch before replacing the empty receipt table, once per trial DB.
  const usageUpgrade = needsStoragePhase
    ? [
        db.prepare('DROP TABLE r10c_supervisor_usage'),
        db.prepare(usageReceiptSchema),
      ]
    : [];
  const stabilitySetup = stability
    ? [
        db.prepare(`CREATE TABLE ${stabilityPrepared} (
      generation INTEGER NOT NULL PRIMARY KEY REFERENCES ${retired}(generation),
      opens_at INTEGER NOT NULL UNIQUE, slot_count INTEGER NOT NULL CHECK(slot_count=${stabilitySlots})
    ) WITHOUT ROWID`),
        ...['UPDATE', 'DELETE'].map((operation) =>
          db.prepare(`CREATE TRIGGER ${stabilityPrepared}_lock_${operation}
      BEFORE ${operation} ON ${stabilityPrepared} BEGIN SELECT RAISE(ABORT,'retained stability schedule'); END`),
        ),
        db.prepare(`DROP TRIGGER ${ticks}_lock_insert`),
        db.prepare(`CREATE TRIGGER ${ticks}_lock_insert BEFORE INSERT ON ${ticks}
      WHEN NOT EXISTS(SELECT 1 FROM ${control} c WHERE c.id=1 AND c.stopped=1 AND c.stopped_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM ${prepared} p WHERE p.opens_at=c.opens_at)
        AND NOT EXISTS(SELECT 1 FROM ${stabilityPrepared} s WHERE s.opens_at=c.opens_at))
      BEGIN SELECT RAISE(ABORT,'sealed schedule'); END`),
      ]
    : [];
  const statements = [
    ...(bootstrap?.statements ?? []),
    record,
    ...stabilitySetup,
    ...tables.map(([table, columns]) => {
      const pairs = columns
        .split(' ')
        .map((column) => `'${column}',${column}`)
        .join(',');
      return db
        .prepare(`INSERT INTO ${evidence}(generation,source,original_rowid,value)
        SELECT ?,'${table}',rowid,json_object(${pairs}) FROM ${table}`)
        .bind(opensAt);
    }),
    ...tables.map(([table]) => db.prepare(`DELETE FROM ${table}`)),
    ...usageUpgrade,
    ...seed,
    db.prepare('INSERT INTO r10br2_control(id,stopped) VALUES(1,1)'),
    schedule.insert,
    db
      .prepare(`INSERT INTO ${stability ? stabilityPrepared : prepared}(generation,opens_at,slot_count)
      SELECT ?,?, CASE WHEN (SELECT count(*) FROM ${ticks})=CAST(? AS INTEGER) AND
        (SELECT count(*) FROM ${slots})=CAST(? AS INTEGER) THEN ? END`)
      .bind(
        opensAt,
        next.opensAt,
        schedule.count,
        next.slots.length,
        next.slots.length,
      ),
  ];
  const results = await db.batch(statements);
  return {
    statements: results.length + Number(Boolean(legacy)) + 1,
    ddl:
      (bootstrap?.statements.length ?? 0) +
      stabilitySetup.length +
      usageUpgrade.length,
    reads: results.reduce(
      (sum, { meta }) => sum + meta.rows_read,
      (bootstrap?.meta.rows_read ?? 0) + usageLayout.meta.rows_read,
    ),
    writes: results.reduce(
      (sum, { meta }) => sum + meta.rows_written,
      bootstrap?.meta.rows_written ?? 0,
    ),
  };
}
