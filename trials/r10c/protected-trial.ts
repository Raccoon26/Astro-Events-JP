import fixture, {
  trialRobots,
  trialRssPath,
} from '../../src/unattended/trial-endpoint';
import { trialQueueConsumer } from '../../src/unattended/trial-queue';
import {
  type TrialQueueWork,
  trialStageSchema,
} from '../../src/unattended/trial-queue-scheduler';
import { workersDevTrialSchemaFor } from '../../src/unattended/trial-schema';
import {
  type TrialIo,
  verifyTrialRobots,
} from '../../src/unattended/trial-transport';
import {
  type CampaignManifest,
  initializeCampaign,
  maxCampaignSlots,
  personalPilotLimit,
  supervisorMeterSchema,
  usageReceiptSchema,
} from './campaign';
import { openTrial } from './dispatch';
import { installSchedule } from './staged-schedule';
import { trialCollectionMs, trialStartDelayMs } from './timing';

export { dispatchProtectedSlot, sealClosedCampaign } from './dispatch';

const trialTables = [
  'r10c_campaign_control',
  'r10c_campaign_slots',
  'r10br2_control',
  'r10br2_slots',
  'r10br4_arm',
  'r10br4_result',
  'r10br4_quarantine',
  'r10br5_stage',
  'r10c_fixture_receipts',
] as const;

function archivePrefix(opensAt: number) {
  if (!Number.isSafeInteger(opensAt) || opensAt <= 0)
    throw Error('INVALID_ARCHIVED_TRIAL');
  return `archive_${opensAt}_`;
}

async function trialTableNames(db: D1Database) {
  const tables = await db
    .prepare(`SELECT name FROM sqlite_schema
      WHERE type='table' AND name NOT IN('_cf_KV','sqlite_sequence')`)
    .all<{ name: string }>();
  let inventory = tables.results.map(({ name }) => name);
  const probeTables = [
    [
      'r10c_d1_final_probe_control',
      'r10c_d1_final_probe_slots',
      'r10c_d1_final_probe_ticks',
      'r10c_d1_final_probe_receipts',
    ],
    [
      'r10c_d1_probe_control',
      'r10c_d1_probe_slots',
      'r10c_d1_probe_ticks',
      'r10c_d1_probe_receipts',
    ],
    ['r10c_closeout_probe_control', 'r10c_closeout_probe_ticks'],
    [
      'r10c_meter_probe_control',
      'r10c_meter_probe_slots',
      'r10c_meter_probe_ticks',
      'r10c_meter_probe_receipts',
    ],
    [
      'r10c_usage_probe_control',
      'r10c_usage_probe_slots',
      'r10c_usage_probe_ticks',
      'r10c_usage_probe_receipts',
    ],
  ];
  for (const group of probeTables) {
    if (!group.some((table) => inventory.includes(table))) continue;
    if (!group.every((table) => inventory.includes(table)))
      throw Error('ARCHIVE_SCHEMA_MISMATCH');
    const terminal = await db
      .prepare(`SELECT 1 FROM ${group[0]}
      WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL
        AND shutdown_verified_at IS NOT NULL`)
      .first();
    if (!terminal) throw Error('DIAGNOSTIC_NOT_CLOSED');
    inventory = inventory.filter((table) => !group.includes(table));
  }
  return inventory;
}

function requireTableInventory(
  actual: readonly string[],
  expected: readonly string[],
) {
  if (
    actual.length !== expected.length ||
    new Set(expected).size !== expected.length ||
    !expected.every((table) => actual.includes(table))
  )
    throw Error('ARCHIVE_SCHEMA_MISMATCH');
}

function tablesForCampaign(inventory: readonly string[], prefix = '') {
  const baseline = trialTables.map((table) => prefix + table);
  return baseline.concat(
    ['r10c_supervisor_meter', 'r10c_supervisor_ticks', 'r10c_supervisor_usage']
      .map((t) => prefix + t)
      .filter((t) => inventory.includes(t)),
  );
}

/** Keep measured diagnostic data separate from the collection-attempt ledger. */
async function excludeClosedDiagnostics(
  db: D1Database,
  inventory: readonly string[],
  diagnostics: readonly number[],
) {
  let remaining = inventory;
  for (const opened of diagnostics) {
    if (!Number.isSafeInteger(opened) || opened <= 0)
      throw Error('INVALID_DIAGNOSTIC_GENERATION');
    const prefix = `r10c_cpu_${opened}_`;
    const diagnosticTables = remaining.filter((table) =>
      table.startsWith(prefix),
    );
    const staged = diagnosticTables.includes(prefix + 'r10c_supervisor_ticks');
    requireTableInventory(diagnosticTables, [
      ...trialTables
        .filter((table) => staged || table !== 'r10c_fixture_receipts')
        .map((table) => prefix + table),
      prefix + 'r10c_supervisor_meter',
      ...(staged ? [prefix + 'r10c_supervisor_ticks'] : []),
      ...(staged && diagnosticTables.includes(prefix + 'r10c_supervisor_usage')
        ? [prefix + 'r10c_supervisor_usage']
        : []),
    ]);
    const terminal = await db
      .prepare(`SELECT 1 FROM ${prefix}r10c_campaign_control
      WHERE id=1 AND opens_at=? AND stopped=1 AND stopped_at IS NOT NULL
        AND shutdown_verified_at IS NOT NULL`)
      .bind(opened)
      .first();
    if (!terminal) throw Error('DIAGNOSTIC_NOT_CLOSED');
    remaining = remaining.filter((table) => !table.startsWith(prefix));
  }
  return remaining;
}

/** Operator-only rotation after the old trial has closed and unbound. */
export async function archiveStoppedTrial(
  db: D1Database,
  oldOpensAt: number,
  preservedOpensAt: readonly number[] = [],
  closedDiagnostics: readonly number[] = [],
) {
  const prefix = archivePrefix(oldOpensAt);
  const tables = await excludeClosedDiagnostics(
    db,
    await trialTableNames(db),
    closedDiagnostics,
  );
  const activeTables = tablesForCampaign(tables);
  requireTableInventory(tables, [
    ...activeTables,
    ...preservedOpensAt.flatMap((opened) =>
      tablesForCampaign(tables, archivePrefix(opened)),
    ),
  ]);
  const stopped = await db
    .prepare(`SELECT 1 FROM r10c_campaign_control
    WHERE id=1 AND opens_at=? AND stopped=1 AND stopped_at IS NOT NULL
    AND shutdown_verified_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=1)`)
    .bind(oldOpensAt)
    .first();
  if (!stopped) throw Error('ARCHIVE_TRIAL_NOT_CLOSED');
  await db.batch(
    activeTables.map((t) =>
      db.prepare(`ALTER TABLE ${t} RENAME TO ${prefix}${t}`),
    ),
  );
}

/**
 * Both controls start stopped. A sealed prior run may remain as an archive.
 * The bridge makes a campaign stop visible to legacy stage authorizations
 * in the same D1 transaction. Never attach the BR6 scheduler to this database.
 */
export async function initializeProtectedTrial(
  db: D1Database,
  manifest: CampaignManifest & {
    stagedCrons?: Readonly<Record<string, string>>;
    splitMeter?: boolean | 'usage' | 'structural';
  },
  archivedOpensAt?: number | readonly number[],
  closedDiagnostics: readonly number[] = [],
) {
  if (manifest.personalPilot && !manifest.stagedCrons)
    throw Error('PERSONAL_PILOT_SCHEDULE_REQUIRED');
  if (manifest.splitMeter && !manifest.stagedCrons)
    throw Error('SPLIT_METER_SCHEDULE_REQUIRED');
  // Only this fixed robots document and feed are eligible for the synthetic trial.
  verifyTrialRobots(trialRobots);
  const tables = await excludeClosedDiagnostics(
    db,
    await trialTableNames(db),
    closedDiagnostics,
  );
  if (archivedOpensAt === undefined) {
    if (tables.length) throw Error('TRIAL_DATABASE_NOT_EMPTY');
    if (manifest.priorPilotCollections)
      throw Error('PILOT_COLLECTION_COUNT_MISMATCH');
  } else {
    const history =
      typeof archivedOpensAt === 'number' ? [archivedOpensAt] : archivedOpensAt;
    const archiveLimit = manifest.personalPilot ? personalPilotLimit : 3;
    if (history.length < 1 || history.length > archiveLimit)
      throw Error('ARCHIVE_SCHEMA_MISMATCH');
    requireTableInventory(
      tables,
      history.flatMap((opened) =>
        tablesForCampaign(tables, archivePrefix(opened)),
      ),
    );
    let historicalCollections = 0;
    for (const opened of history) {
      const prefix = archivePrefix(opened);
      const stopped = await db
        .prepare(`SELECT (SELECT count(*) FROM ${prefix}r10c_campaign_slots
          WHERE claimed_at IS NOT NULL) AS collections FROM ${prefix}r10c_campaign_control
          WHERE id=1 AND opens_at=? AND expires_at<=? AND stopped=1
          AND stopped_at IS NOT NULL AND shutdown_verified_at IS NOT NULL`)
        .bind(opened, manifest.opensAt)
        .first<{ collections: number }>();
      if (!stopped) throw Error('ARCHIVE_TRIAL_NOT_CLOSED');
      historicalCollections += stopped.collections;
    }
    if (historicalCollections !== (manifest.priorPilotCollections ?? 0))
      throw Error('PILOT_COLLECTION_COUNT_MISMATCH');
  }
  if (manifest.stagedCrons && manifest.closeoutAt === undefined)
    throw Error('INVALID_SUPERVISOR_CLOSEOUT');
  await initializeCampaign(db, manifest);
  if (manifest.stagedCrons && manifest.closeoutAt !== undefined)
    await installSchedule(
      db,
      manifest.slots.map((s) => s.at),
      manifest.opensAt,
      manifest.closeoutAt,
      manifest.expiresAt,
      manifest.stagedCrons,
      manifest.splitMeter,
    );
  await db.batch(protectedTrialSchema(manifest).map((sql) => db.prepare(sql)));
}

export function protectedTrialSchema(
  manifest: CampaignManifest & {
    stagedCrons?: Readonly<Record<string, string>>;
    splitMeter?: boolean | 'usage' | 'structural';
  },
) {
  return [
    ...workersDevTrialSchemaFor(maxCampaignSlots),
    trialStageSchema,
    ...(manifest.priorPilotCollections || manifest.stagedCrons
      ? [supervisorMeterSchema]
      : []),
    ...(manifest.splitMeter === 'usage' || manifest.splitMeter === 'structural'
      ? [usageReceiptSchema]
      : []),
    `CREATE TABLE r10c_fixture_receipts (
        slot INTEGER NOT NULL REFERENCES r10c_campaign_slots(at),
        phase INTEGER NOT NULL CHECK(phase IN(1,3)), PRIMARY KEY(slot,phase)
      )`,
    'INSERT INTO r10br2_control VALUES(1,1)',
    `CREATE TRIGGER r10c_arm_stage_${manifest.opensAt} AFTER INSERT ON r10br2_slots
       BEGIN
         SELECT CASE WHEN NOT EXISTS (
           SELECT 1 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=NEW.scheduled_at
           WHERE c.id=1 AND c.stopped=0 AND c.stopped_at IS NULL AND c.opens_at<=NEW.started_at
             AND c.expires_at>NEW.started_at AND s.ordinal=NEW.ordinal AND s.claimed_at=NEW.started_at
             AND s.settled_at IS NULL) THEN RAISE(ABORT,'unapproved trial stage') END;
         UPDATE r10br2_control SET stopped=0 WHERE id=1;
         INSERT INTO r10br4_arm(slot,armed_at,mode) VALUES(NEW.scheduled_at,NEW.scheduled_at,'https');
         INSERT INTO r10br5_stage(slot,generation,armed_at,deadline)
         SELECT NEW.scheduled_at,NEW.started_at,NEW.scheduled_at,MIN(NEW.started_at+${trialCollectionMs},expires_at)
         FROM r10c_campaign_control WHERE id=1;
       END`,
    `CREATE TRIGGER r10c_stop_stages_${manifest.opensAt} AFTER UPDATE ON r10c_campaign_control
      WHEN NEW.stopped=1 OR NEW.stopped_at IS NOT NULL
      BEGIN UPDATE r10br2_control SET stopped=1 WHERE id=1; END`,
  ];
}

// Post-transition guard for the processor's atomic write and delivery batch.
function deliveryPermit(db: D1Database, now: number, message: TrialQueueWork) {
  return db
    .prepare(`SELECT MIN(c.expires_at,p.deadline,p.generation+${trialCollectionMs}) AS deadline FROM r10c_campaign_control c
          JOIN r10c_campaign_slots s ON s.at=?2 AND s.claimed_at=?3
          JOIN r10br5_stage p ON p.slot=s.at AND p.generation=s.claimed_at
          JOIN r10br2_slots r ON r.scheduled_at=p.slot AND r.started_at=p.generation AND r.finished=0
          JOIN r10br4_arm a ON a.slot=p.slot AND a.armed_at=p.armed_at AND a.mode='https'
          WHERE c.id=1 AND ${openTrial} AND s.settled_at IS NULL AND p.deadline>?1 AND p.phase=?4
            AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)`)
    .bind(now, message.slot, message.generation, message.phase);
}

/** A residual delivery is acknowledged by returning, without retry or new work. */
export function protectedTrialConsumer(io: TrialIo, clock = Date.now) {
  const consume = trialQueueConsumer(io, clock, deliveryPermit).queue;
  if (!consume) throw Error('TRIAL_QUEUE_HANDLER_MISSING');
  return consume;
}

export function protectedFixture(clock = Date.now) {
  return async (
    request: Parameters<typeof fixture.fetch>[0],
    env: { ENDPOINT_HOST?: string; TRIAL_DB?: D1Database },
  ) => {
    const response = fixture.fetch(request, env);
    if (!response.ok || !env.TRIAL_DB)
      return new Response(null, { status: 404 });
    try {
      const path = new URL(request.url).pathname;
      // Evaluate in the existing fixture invocation before admitting a receipt.
      if (path === '/robots.txt') verifyTrialRobots(trialRobots);
      const eligible =
        await env.TRIAL_DB.prepare(`INSERT OR IGNORE INTO r10c_fixture_receipts
        SELECT s.at,p.phase FROM r10c_campaign_control c
        JOIN r10c_campaign_slots s ON s.at>?1-?3 AND s.at<=?1
        JOIN r10br5_stage p ON p.slot=s.at AND p.generation=s.claimed_at
        WHERE c.id=1 AND ${openTrial} AND s.settled_at IS NULL AND p.deadline>?1 AND p.phase=?2
        RETURNING slot`)
          .bind(
            clock(),
            path === trialRssPath ? 3 : 1,
            trialStartDelayMs + trialCollectionMs,
          )
          .first();
      if (eligible) return response;
    } catch {
      // An unavailable guard must never expose the fixture.
    }
    return new Response(null, { status: 404 });
  };
}
